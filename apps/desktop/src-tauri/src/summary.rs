pub fn generate(text: &str, zh: bool) -> Result<String, String> {
    let model = std::env::var_os("OCTSUM_LOCAL_MODEL").ok_or("model")?;
    let path = std::path::PathBuf::from(model);
    if !path.is_absolute() || !path.is_file() {
        return Err("model".into());
    }
    let instruction = if zh {
        "请用中文总结下文的核心观点和结论，保留已有时间戳，不要编造事实。"
    } else {
        "Summarize the main points and conclusions in English. Retain existing timestamps. Use only the source material."
    };
    crate::engine::generate(&path, format!("{instruction}\n{text}\n\n{instruction}\n"))
}
#[tauri::command]
pub async fn local_summary(text: String, zh: bool) -> Result<Option<String>, String> {
    if std::env::var_os("OCTSUM_LOCAL_MODEL").is_none() {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || generate(&text, zh))
        .await
        .map_err(|_| "model")?
        .map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn model_failure_is_recoverable() {
        let old = std::env::var_os("OCTSUM_LOCAL_MODEL");
        std::env::set_var("OCTSUM_LOCAL_MODEL", "missing.gguf");
        let result = generate("hello", false);
        if let Some(value) = old {
            std::env::set_var("OCTSUM_LOCAL_MODEL", value)
        } else {
            std::env::remove_var("OCTSUM_LOCAL_MODEL")
        }
        assert_eq!(result, Err("model".to_owned()));
    }
}
