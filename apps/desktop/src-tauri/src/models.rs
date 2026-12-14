use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::{ipc::Channel, Manager};
#[derive(Deserialize)]
struct Entry {
    id: String,
    file: String,
    size: u64,
    sha: String,
}
fn all() -> Vec<Entry> {
    serde_json::from_str(include_str!("../models.json")).expect("catalog")
}
fn entry(id: &str) -> Result<Entry, String> {
    all()
        .into_iter()
        .find(|m| m.id == id)
        .ok_or("invalid".into())
}
pub fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|p| p.join("models"))
        .map_err(|_| "folder".into())
}
pub fn installed(dir: &Path, id: &str) -> Option<PathBuf> {
    let m = entry(id).ok()?;
    let path = dir.join(m.file);
    path.symlink_metadata()
        .ok()
        .filter(|meta| meta.is_file() && meta.len() == m.size)
        .map(|_| path)
}
#[tauri::command]
pub fn list_models(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = root(&app)?;
    Ok(all()
        .into_iter()
        .filter(|m| installed(&dir, &m.id).is_some())
        .map(|m| m.id)
        .collect())
}
fn save(
    mut source: impl Read,
    dir: &Path,
    m: &Entry,
    mut report: impl FnMut(u64),
) -> Result<(), String> {
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "folder")?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    let mut size = 0;
    let mut last = 0;
    loop {
        let n = source.read(&mut buf).map_err(|_| "network")?;
        if n == 0 {
            break;
        }
        size += n as u64;
        if size > m.size {
            return Err("checksum".into());
        }
        tmp.write_all(&buf[..n]).map_err(|_| "folder")?;
        hash.update(&buf[..n]);
        let pct = size * 100 / m.size;
        if pct != last {
            report(pct);
            last = pct
        }
    }
    if size != m.size || format!("{:x}", hash.finalize()) != m.sha {
        return Err("checksum".into());
    }
    tmp.as_file().sync_all().map_err(|_| "folder")?;
    tmp.persist_noclobber(dir.join(&m.file))
        .map_err(|_| "folder")?;
    Ok(())
}
#[tauri::command]
pub async fn install_model(
    app: tauri::AppHandle,
    id: String,
    updates: Channel<u64>,
) -> Result<(), String> {
    let dir = root(&app)?;
    let m = entry(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|_| "folder")?;
        if installed(&dir, &id).is_some() {
            return Ok(());
        }
        let response = fetch(&m)?;
        save(response, &dir, &m, |value| {
            let _ = updates.send(value);
        })
    })
    .await
    .map_err(|_| "failed")?
}
#[tauri::command]
pub fn remove_model(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let path = root(&app)?.join(entry(&id)?.file);
    fs::remove_file(path).map_err(|_| "folder".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalog() {
        assert_eq!(
            all().iter().map(|m| m.id.clone()).collect::<Vec<_>>(),
            ["qwen", "cohere", "zh", "en", "translate"]
        );
        assert!(entry("../file").is_err())
    }
    #[test]
    fn integrity() {
        let d = tempfile::tempdir().unwrap();
        let mut m = entry("zh").unwrap();
        m.size = 3;
        m.sha = format!("{:x}", Sha256::digest(b"abc"));
        for bytes in ["a", "xyz", "abcd"] {
            assert!(save(bytes.as_bytes(), d.path(), &m, |_| {}).is_err());
            assert_eq!(fs::read_dir(d.path()).unwrap().count(), 0)
        }
        save("abc".as_bytes(), d.path(), &m, |_| {}).unwrap();
        assert!(save("abc".as_bytes(), d.path(), &m, |_| {}).is_err())
    }
}

fn fetch(m: &Entry) -> Result<reqwest::blocking::Response, String> {
    let response = reqwest::blocking::Client::builder()
        .https_only(true)
        .user_agent("OctSum-Local/0.1")
        .referer(false)
        .redirect(reqwest::redirect::Policy::custom(|a| {
            if a.previous().len() < 6
                && a.url()
                    .host_str()
                    .is_some_and(|h| h.ends_with(".modelscope.cn"))
            {
                a.follow()
            } else {
                a.error("redirect")
            }
        }))
        .connect_timeout(std::time::Duration::from_secs(30))
        .timeout(std::time::Duration::from_secs(7200))
        .build()
        .map_err(|_| "network")?
        .get("https://modelscope.cn/api/v1/models/xiewenhao003/haoai/repo")
        .query(&[("Revision", "master"), ("FilePath", m.file.as_str())])
        .header("Accept-Encoding", "identity")
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|_| "network")?;
    Ok(response)
}
#[test]
#[ignore = "downloads the English alignment model"]
fn public_download() {
    let dir = tempfile::tempdir().unwrap();
    let m = entry("en").unwrap();
    let response = fetch(&m).unwrap();
    eprintln!(
        "status {} length {:?}",
        response.status(),
        response.content_length()
    );
    save(response, dir.path(), &m, |_| {}).unwrap();
    assert!(installed(dir.path(), "en").is_some())
}
