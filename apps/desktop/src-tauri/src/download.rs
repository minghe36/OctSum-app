const DOWNLOAD_PROGRESS_PREFIX: &str = "SUMVUE_PROGRESS\t";

fn parse_download_progress(line: &str) -> Option<f64> {
    let fields: Vec<_> = line
        .strip_prefix(DOWNLOAD_PROGRESS_PREFIX)?
        .split('\t')
        .collect();
    if fields.len() < 5 {
        return None;
    }
    let downloaded = fields[0].parse::<f64>().ok()?;
    let total = fields[1]
        .parse::<f64>()
        .ok()
        .filter(|n| *n > 0.0)
        .or_else(|| fields[2].parse::<f64>().ok().filter(|n| *n > 0.0))?;
    if !downloaded.is_finite() || !total.is_finite() || downloaded < 0.0 {
        return None;
    }
    let formats: serde_json::Value = serde_json::from_str(fields[4]).unwrap_or_default();
    let (index, count) = formats
        .as_array()
        .and_then(|formats| {
            formats
                .iter()
                .position(|format| {
                    format.get("format_id").and_then(serde_json::Value::as_str) == Some(fields[3])
                })
                .map(|index| (index, formats.len()))
        })
        .unwrap_or((0, 1));
    let fraction = (downloaded / total).clamp(0.0, 1.0);
    if let Some(formats) = formats.as_array().filter(|formats| formats.len() == count) {
        let sizes: Option<Vec<f64>> = formats
            .iter()
            .enumerate()
            .map(|(position, format)| {
                if position == index {
                    return Some(total);
                }
                format
                    .get("filesize")
                    .and_then(serde_json::Value::as_f64)
                    .filter(|size| size.is_finite() && *size > 0.0)
                    .or_else(|| {
                        format
                            .get("filesize_approx")
                            .and_then(serde_json::Value::as_f64)
                            .filter(|size| size.is_finite() && *size > 0.0)
                    })
            })
            .collect();
        if let Some(sizes) = sizes.filter(|sizes| !sizes.is_empty()) {
            let completed: f64 = sizes.iter().take(index).sum();
            let combined: f64 = sizes.iter().sum();
            return Some(((completed + fraction * total) / combined).clamp(0.0, 1.0));
        }
    }
    // If stream sizes are unavailable, use the measured fraction of each stream.
    Some((index as f64 + fraction) / count as f64)
}
fn compatible_format(max_height: u32, separate: bool) -> String {
    let combined = format!(
        "best[height<={max_height}][ext=mp4][vcodec~='^(avc|h264)'][acodec~='^(mp4a|aac)']"
    );
    if separate {
        // Include combined streams in the comparison: a lower video-only stream
        // must not outrank a higher combined stream. Existing AAC is kept;
        // yt-dlp adds audio only when the selected video has none.
        format!("bestvideo*[height<={max_height}][vcodec~='^(avc|h264)'][acodec~='^(none|mp4a|aac)']+bestaudio[acodec~='^(mp4a|aac)']/{combined}")
    } else {
        combined
    }
}

use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Command, Stdio},
};
use tauri::ipc::Channel;

pub(super) fn arguments(input: &str, captions: bool) -> Result<Vec<String>, String> {
    let url = url::Url::parse(input).map_err(|_| "invalid")?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("invalid".into());
    }
    let format = format!(
        "{}/bestvideo*+bestaudio/best",
        compatible_format(2160, true)
    );
    let mut args=vec!["--ignore-config","--no-plugin-dirs","--no-playlist","--no-overwrites","--no-simulate","--windows-filenames","--newline","--progress","--progress-delta","0.5","--progress-template",
"download:SUMVUE_PROGRESS\t%(progress.downloaded_bytes)s\t%(progress.total_bytes)s\t%(progress.total_bytes_estimate)s\t%(info.format_id)s\t%(info.requested_formats)j\t%(progress.speed)s",
 "-o","%(title).100s [%(id).40s].%(ext)s","-f",&format];
    if captions {
        args.extend([
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            "zh-Hans,zh-CN,zh,en",
            "--sub-format",
            "vtt",
        ])
    }
    args.extend(["--", input]);
    Ok(args.into_iter().map(String::from).collect())
}

pub fn run(
    input: String,
    captions: bool,
    dir: &Path,
    updates: Channel<f64>,
) -> Result<String, String> {
    let args = arguments(&input, captions)?;
    std::fs::create_dir_all(dir).map_err(|_| "folder")?;
    let mut cmd = Command::new("yt-dlp");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .current_dir(dir)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "missing")?;
    let mut stream = BufReader::new(child.stdout.take().unwrap());
    let mut line = Vec::new();
    loop {
        line.clear();
        match stream.read_until(b'\n', &mut line) {
            Ok(0) => break,
            Ok(_) => {
                if let Some(fraction) =
                    parse_download_progress(String::from_utf8_lossy(&line).trim_end())
                {
                    let _ = updates.send(fraction);
                }
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("failed".into());
            }
        }
    }
    if !child.wait().is_ok_and(|status| status.success()) {
        return Err("failed".into());
    }
    if !captions {
        return Ok(String::new());
    }
    let mut files = std::fs::read_dir(dir)
        .map_err(|_| "folder")?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "vtt"))
        .collect::<Vec<_>>();
    files.sort_by_key(|p| !p.to_string_lossy().contains(".zh"));
    for path in files {
        if path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() < 8_000_000)
        {
            if let Ok(text) = std::fs::read_to_string(path) {
                if !text.trim().is_empty() {
                    return Ok(text);
                }
            }
        }
    }
    Ok(String::new())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_options_and_files() {
        for s in ["--exec=foo", "file:///tmp/x", "https://a:b@example.com"] {
            assert!(arguments(s, false).is_err())
        }
        let a = arguments("https://example.com/watch?v=a&x=b", true).unwrap();
        assert_eq!(a[a.len() - 2], "--");
        assert!(a.contains(&"--write-subs".to_owned()));
    }
    #[test]
    fn progress() {
        assert_eq!(
            parse_download_progress("SUMVUE_PROGRESS\t2\t4\t0\t1\t[]"),
            Some(0.5)
        );
        assert_eq!(parse_download_progress("bad"), None)
    }
}

#[test]
#[ignore = "requires yt-dlp and a local HTTP video fixture"]
fn fixture_download() {
    let url = std::env::var("OCTSUM_TEST_VIDEO").unwrap();
    let dir = std::env::temp_dir().join(format!("octsum-test-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let updates = Channel::new(|_| Ok(()));
    assert_eq!(run(url, true, &dir, updates).unwrap(), "");
    assert!(std::fs::read_dir(&dir).unwrap().flatten().any(|file| file
        .path()
        .extension()
        .is_some_and(|x| x == "mp4")
        && file.metadata().unwrap().len() > 0));
    std::fs::remove_dir_all(dir).unwrap();
}
