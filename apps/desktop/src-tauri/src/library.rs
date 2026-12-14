use crate::{engine, models};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;
fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .download_dir()
        .map_err(|_| "folder")?
        .join("OctSum"))
}
fn resolve(base: &Path, dir: &Path) -> Result<PathBuf, String> {
    if dir.parent() != Some(base)
        || !dir
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.bytes().all(|v| v.is_ascii_digit()))
        || !dir.symlink_metadata().is_ok_and(|m| m.is_dir())
    {
        return Err("folder".into());
    }
    engine::media_file(dir)
}
#[tauri::command]
pub fn play_media(app: tauri::AppHandle, dir: PathBuf) -> Result<PathBuf, String> {
    let file = resolve(&root(&app)?, &dir)?;
    app.asset_protocol_scope()
        .allow_file(&file)
        .map_err(|_| "media")?;
    Ok(file)
}
#[tauri::command]
pub async fn import_media(app: tauri::AppHandle) -> Result<Option<(PathBuf, String)>, String> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter(
            "Media",
            &[
                "mp4", "mov", "webm", "mkv", "m4a", "mp3", "wav", "ogg", "opus",
            ],
        )
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let base = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let source = file.path();
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(
            ext.as_str(),
            "mp4" | "mov" | "webm" | "mkv" | "m4a" | "mp3" | "wav" | "ogg" | "opus"
        ) || !source.is_file()
        {
            return Err("media".into());
        }
        fs::create_dir_all(&base).map_err(|_| "folder")?;
        let dir = base.join(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| "folder")?
                .as_nanos()
                .to_string(),
        );
        fs::create_dir(&dir).map_err(|_| "folder")?;
        let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "folder")?;
        std::io::copy(&mut fs::File::open(source).map_err(|_| "media")?, &mut tmp)
            .map_err(|_| "folder")?;
        tmp.persist_noclobber(dir.join(format!("media.{ext}")))
            .map_err(|_| "folder")?;
        Ok(Some((dir, file.file_name())))
    })
    .await
    .map_err(|_| "failed")?
}
#[tauri::command]
pub async fn recognize(
    app: tauri::AppHandle,
    dir: PathBuf,
    model: String,
    lang: String,
) -> Result<String, String> {
    let media = resolve(&root(&app)?, &dir)?;
    let models = models::root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = tempfile::Builder::new()
            .prefix("transcript-")
            .tempdir_in(dir)
            .map_err(|_| "folder")?;
        let text = engine::transcribe_file(&media, out.path(), &models, &model, &lang)?;
        let _ = out.keep();
        Ok(text)
    })
    .await
    .map_err(|_| "failed")?
}
#[test]
fn confines_media() {
    let temp = tempfile::tempdir().unwrap();
    let base = temp.path();
    for name in ["123", "other"] {
        let d = base.join(name);
        fs::create_dir(&d).unwrap();
        fs::write(d.join("视频.mp4"), []).unwrap();
        assert_eq!(resolve(base, &d).is_ok(), name == "123");
    }
    assert!(resolve(&base.join("other"), &base.join("123")).is_err());
}
