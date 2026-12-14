mod args;
use args::Args;
use octsum_local as local;
use serde_json::{json, Value};
use std::{fs, io::Read, path::PathBuf};
fn error(_: &str, _: &str) -> String {
    "INVALID_ARGUMENT".into()
}
fn run(a: &Args) -> Result<Value, String> {
    if a.flag("version") {
        return Ok(json!(env!("CARGO_PKG_VERSION")));
    }
    if a.flag("help") || matches!(a.command(), "help" | "") {
        return Ok(json!("octsum download URL... | transcribe FILE | summarize FILE/--stdin | submit URL --action download|transcribe|summarize | doctor [--workspace DIR] [--language zh|en] [--model qwen|cohere] [--json] [--dry-run]"));
    }
    let models = std::env::var_os("OCTSUM_MODELS_DIR")
        .map(PathBuf::from)
        .or_else(|| dirs::data_local_dir().map(|p| p.join("org.octsum.local/models")))
        .ok_or("folder")?;
    if a.command() == "doctor" {
        return Ok(
            json!({"models": (["qwen","cohere","zh","en","translate"].into_iter().filter(|id|local::has_model(&models,id)).collect::<Vec<_>>()),"local":true}),
        );
    }
    let remote = matches!(a.command(), "submit" | "download");
    let action = if a.command() == "submit" {
        a.value("action").unwrap_or("download")
    } else {
        a.command()
    };
    let lang = a.value("language").or(a.value("lang")).unwrap_or("zh");
    let model = a.value("model").unwrap_or("qwen");
    if !matches!(action, "download" | "transcribe" | "summarize")
        || !matches!(lang, "zh" | "en")
        || !matches!(model, "qwen" | "cohere")
        || a.flag("stdin") && (remote || action != "summarize" || a.words.len() > 1)
        || (!a.flag("stdin") && a.subcommand().is_empty())
    {
        return Err("INVALID_ARGUMENT".into());
    }
    let mut inputs = a.words[1..].to_vec();
    if a.flag("stdin") {
        inputs.push(String::new())
    }
    for input in &inputs {
        if remote {
            local::check_url(input)?
        } else if !a.flag("stdin") && !PathBuf::from(input).is_file() {
            return Err("file".into());
        }
    }
    if a.flag("dry-run") {
        return Ok(json!({"action":action,"count":inputs.len()}));
    }
    let root = a
        .value("workspace")
        .map(PathBuf::from)
        .or_else(|| dirs::download_dir().map(|p| p.join("OctSum")))
        .ok_or("folder")?;
    fs::create_dir_all(&root).map_err(|_| "folder")?;
    let mut results = vec![];
    for input in inputs {
        let dir = tempfile::Builder::new()
            .prefix("task-")
            .tempdir_in(&root)
            .map_err(|_| "folder")?
            .keep();
        let mut text = String::new();
        if remote {
            text = local::fetch_video(
                input.clone(),
                &dir,
                action == "summarize" && a.value("model").is_none(),
            )?
        }
        if action == "transcribe" || remote && action == "summarize" && text.trim().is_empty() {
            text = if remote {
                local::transcribe(&dir, &models, model, lang)?
            } else {
                local::transcribe_file(input.as_ref(), &dir, &models, model, lang)?
            };
        }
        if action == "summarize" {
            if !remote {
                if a.flag("stdin") {
                    std::io::stdin()
                        .take(2000001)
                        .read_to_string(&mut text)
                        .map_err(|_| "stdin")?;
                } else {
                    text = fs::read_to_string(input).map_err(|_| "file")?
                }
            }
            if text.len() > 2000000 {
                return Err("too_long".into());
            }
            let excerpt = extract(&text);
            if excerpt.is_empty() {
                return Err("no_text".into());
            }
            text = if std::env::var_os("OCTSUM_LOCAL_MODEL").is_some() {
                local::generate(&excerpt, lang == "zh")?
            } else {
                excerpt
            };
            fs::write(dir.join("summary.txt"), &text).map_err(|_| "folder")?;
        }
        results.push(json!({"dir":dir,"text":text}))
    }
    Ok(json!(results))
}
fn extract(s: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut lines: Vec<_> = s
        .lines()
        .map(str::trim)
        .filter(|v| {
            !v.is_empty()
                && !v.contains("-->")
                && !v.starts_with("WEBVTT")
                && !v.chars().all(|c| c.is_ascii_digit())
        })
        .flat_map(|v| v.split_inclusive(['。', '！', '？', '.', '!', '?']))
        .filter(|v| seen.insert(*v))
        .enumerate()
        .collect();
    lines.sort_by_key(|(_, s)| std::cmp::Reverse(s.chars().count().min(180)));
    lines.truncate(8.min(lines.len().div_ceil(3)));
    lines.sort_by_key(|(i, _)| *i);
    lines
        .into_iter()
        .map(|(_, v)| v)
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(1800)
        .collect()
}
fn main() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let json_mode = args.iter().any(|v| v == "--json");
    match Args::parse(args).and_then(|a| run(&a)) {
        Ok(v) => {
            if json_mode {
                println!("{v}")
            } else if let Some(s) = v.as_str() {
                println!("{s}")
            } else {
                println!("{v:#}")
            }
        }
        Err(e) => {
            eprintln!("{}", json!({"error":e}));
            std::process::exit(1)
        }
    }
}
#[test]
fn dry() {
    let a = Args::parse(["download", "https://example.org/video", "--dry-run"].map(String::from))
        .unwrap();
    assert_eq!(run(&a).unwrap()["count"], 1);
    assert!(Args::parse(["--cloud".into()]).is_err())
}
#[test]
fn captions() {
    assert_eq!(
        extract("WEBVTT\n00:00:01.000 --> 00:00:02.000\n你好。\n你好。"),
        "你好。"
    )
}
