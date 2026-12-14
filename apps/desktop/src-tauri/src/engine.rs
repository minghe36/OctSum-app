use crate::{align, binary, models};
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufReader, Read, Write},
    path::Path,
    process::{Child, ChildStdout, Command, Stdio},
};
struct Process(Child);
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
struct Engine {
    proc: Process,
    out: BufReader<ChildStdout>,
    id: u64,
}
fn command(path: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}
impl Engine {
    fn load(file: &Path, backend: &str) -> Result<Self, String> {
        let mut path = std::env::current_exe().map_err(|_| "engine")?;
        if cfg!(test) {
            path.pop();
        }
        path.set_file_name(format!("octopus-engine{}", std::env::consts::EXE_SUFFIX));
        let mut proc = Process(
            command(&path)
                .args(["serve", "--parent-pid", &std::process::id().to_string()])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| "engine")?,
        );
        let out = BufReader::new(proc.0.stdout.take().unwrap());
        let mut e = Self { proc, out, id: 0 };
        let kind = if backend == "llm" {
            "llm"
        } else if backend == "index-translate" {
            "translation"
        } else {
            "asr"
        };
        e.call(json!({"op":"load","kind":kind,"model":file,"backend":backend,"threads":4,"use_gpu":true}),&[])?;
        Ok(e)
    }
    fn call(&mut self, mut q: Value, pcm: &[f32]) -> Result<(Value, Option<Vec<f32>>), String> {
        self.id += 1;
        q["version"] = json!(1);
        q["id"] = json!(self.id);
        if !pcm.is_empty() {
            q["pcm_f32le_bytes"] = json!(binary::byte_len(pcm.len())?)
        }
        let input = self.proc.0.stdin.as_mut().ok_or("engine")?;
        writeln!(input, "{q}").map_err(|_| "engine")?;
        if !pcm.is_empty() {
            binary::write_pcm(input, pcm)?
        }
        input.flush().map_err(|_| "engine")?;
        let frame = binary::read_response(&mut self.out)?.ok_or("engine")?;
        let mut v = frame.envelope;
        if v["ok"] != true || v["id"] != self.id {
            return Err("engine".into());
        }
        Ok((v["result"].take(), frame.floats))
    }
}
pub fn transcribe(dir: &Path, root: &Path, model: &str, lang: &str) -> Result<String, String> {
    let media = media_file(dir)?;
    transcribe_file(&media, dir, root, model, lang)
}
pub fn media_file(dir: &Path) -> Result<std::path::PathBuf, String> {
    fs::read_dir(dir)
        .map_err(|_| "folder")?
        .flatten()
        .map(|e| e.path())
        .find(|p| {
            p.symlink_metadata().is_ok_and(|m| m.is_file())
                && matches!(
                    p.extension().and_then(|e| e.to_str()),
                    Some("mp4" | "webm" | "mkv" | "mov" | "mp3" | "m4a" | "wav" | "opus" | "ogg")
                )
        })
        .ok_or_else(|| "media".into())
}
pub fn transcribe_file(
    media: &Path,
    dir: &Path,
    root: &Path,
    model: &str,
    lang: &str,
) -> Result<String, String> {
    if !matches!(lang, "zh" | "en") || !matches!(model, "qwen" | "cohere") {
        return Err("invalid".into());
    }
    let path = models::installed(root, model).ok_or("model")?;
    let mut asr = Engine::load(&path, if model == "qwen" { "qwen3" } else { "cohere" })?;
    let mut aligner = if let Some(p) = models::installed(root, lang) {
        Some((Engine::load(&p, "wav2vec2")?, align::vocab(&p)?))
    } else {
        None
    };
    let mut decoder = Process(
        command(Path::new("ffmpeg"))
            .args([
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-i",
            ])
            .arg(media)
            .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "media")?,
    );
    let mut audio = decoder.0.stdout.take().unwrap();
    let mut start = 0.;
    let mut result = String::new();
    let mut output = fs::File::create_new(dir.join("transcript.vtt")).map_err(|_| "folder")?;
    writeln!(output, "WEBVTT\n").map_err(|_| "folder")?;
    let mut wordfile = if aligner.is_some() {
        Some(fs::File::create_new(dir.join("words.jsonl")).map_err(|_| "folder")?)
    } else {
        None
    };
    loop {
        let mut bytes = Vec::new();
        audio
            .by_ref()
            .take(20 * 16000 * 4)
            .read_to_end(&mut bytes)
            .map_err(|_| "media")?;
        if bytes.len() < 6400 {
            break;
        }
        let pcm: Vec<_> = bytes
            .chunks_exact(4)
            .map(|x| f32::from_le_bytes(x.try_into().unwrap()))
            .collect();
        let duration = pcm.len() as f64 / 16000.;
        let (data, _) = asr.call(json!({"op":"transcribe","language":lang}), &pcm)?;
        let text = data["segments"]
            .as_array()
            .ok_or("engine")?
            .iter()
            .filter_map(|s| s["text"].as_str())
            .collect::<Vec<_>>()
            .join(" ");
        if !text.trim().is_empty() {
            let cue = format!(
                "{} --> {}\n{}\n\n",
                stamp(start),
                stamp(start + duration),
                text.trim()
            );
            output.write_all(cue.as_bytes()).map_err(|_| "folder")?;
            result.push_str(&cue);
            if let (Some((ctc, vocab)), Some(file)) = (&mut aligner, &mut wordfile) {
                let (m, values) = ctc.call(json!({"op":"ctc_logits"}), &pcm)?;
                let words = align::words(
                    &text,
                    vocab,
                    &values.ok_or("align")?,
                    m["vocab"].as_u64().ok_or("align")? as usize,
                    m["blank_id"].as_u64().unwrap_or(0) as usize,
                    start,
                    duration,
                );
                for word in words {
                    writeln!(file, "{word}").map_err(|_| "folder")?
                }
            }
        }
        start += duration;
    }
    drop(audio);
    if !decoder.0.wait().is_ok_and(|s| s.success()) {
        return Err("media".into());
    }
    Ok(result)
}
fn stamp(s: f64) -> String {
    let n = (s * 1000.).round() as u64;
    format!(
        "{:02}:{:02}:{:02}.{:03}",
        n / 3600000,
        n / 60000 % 60,
        n / 1000 % 60,
        n % 1000
    )
}
#[tauri::command]
pub async fn translate_summary(
    app: tauri::AppHandle,
    text: String,
    target: String,
) -> Result<String, String> {
    let root = models::root(&app)?;
    if !matches!(target.as_str(), "zh" | "en") {
        return Err("invalid".into());
    }
    tauri::async_runtime::spawn_blocking(move || translate(&root, &text, &target))
        .await
        .map_err(|_| "engine")?
}
fn translate(root: &Path, text: &str, target: &str) -> Result<String, String> {
    let mut e = Engine::load(
        &models::installed(root, "translate").ok_or("model")?,
        "index-translate",
    )?;
    let (r,_)=e.call(json!({"op":"translate_text","source_language":"auto","target_language":target,"text":text}),&[])?;
    r.as_str().map(str::to_owned).ok_or("engine".into())
}
#[test]
#[ignore = "requires local models and speech"]
fn smoke() {
    let root = std::path::PathBuf::from(std::env::var_os("TEST_MODELS").unwrap());
    let zh = tempfile::tempdir().unwrap();
    fs::copy(
        std::env::var_os("TEST_ZH").unwrap(),
        zh.path().join("sample.wav"),
    )
    .unwrap();
    let text = transcribe(zh.path(), &root, "qwen", "zh").unwrap();
    println!("{text}");
    assert!(zh.path().join("words.jsonl").metadata().unwrap().len() > 0);
    for model in ["qwen", "cohere"] {
        let d = tempfile::tempdir().unwrap();
        fs::copy(
            std::env::var_os("TEST_SPEECH").unwrap(),
            d.path().join("sample.wav"),
        )
        .unwrap();
        let text = transcribe(d.path(), &root, model, "en").unwrap();
        println!("{model} {text}");
        assert!(!text.is_empty());
        assert!(d.path().join("words.jsonl").metadata().unwrap().len() > 0);
    }
    assert!(!translate(&root, "Hello world", "zh").unwrap().is_empty());
}

pub fn generate(model: &Path, prompt: String) -> Result<String, String> {
    let mut e = Engine::load(model, "llm")?;
    let (text, _) = e.call(
        json!({"op":"generate","prompt":prompt,"max_tokens":768}),
        &[],
    )?;
    text.as_str()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
        .ok_or("model".into())
}
