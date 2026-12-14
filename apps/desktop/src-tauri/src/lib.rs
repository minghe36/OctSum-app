mod align;
mod binary;
mod download;
mod engine;
mod library;
mod models;
mod summary;
use tauri::{ipc::Channel, Manager};

#[tauri::command]
async fn download_video(
    app: tauri::AppHandle,
    input: String,
    captions: bool,
    model: String,
    lang: String,
    updates: Channel<f64>,
) -> Result<(String, String, bool), String> {
    let models = models::root(&app)?;
    let root = app
        .path()
        .download_dir()
        .map_err(|_| "folder")?
        .join("OctSum");
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&root).map_err(|_| "folder")?;
        let id = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| "folder")?
            .as_nanos();
        let dir = root.join(id.to_string());
        std::fs::create_dir(&dir).map_err(|_| "folder")?;
        let result = download::run(input, captions && model.is_empty(), &dir, updates);
        if result.is_err() {
            let _ = std::fs::remove_dir(&dir);
        }
        let text = result?;
        let folder = dir.to_string_lossy().into_owned();
        if captions && !model.is_empty() {
            return match engine::transcribe(&dir, &models, &model, &lang) {
                Ok(v) => Ok((folder, v, false)),
                Err(_) => Ok((folder, String::new(), true)),
            };
        }
        Ok((folder, text, false))
    })
    .await
    .map_err(|_| "failed")?
}
pub fn launch(context: tauri::Context<tauri::Wry>) {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            library::import_media,
            library::play_media,
            library::recognize,
            download_video,
            summary::local_summary,
            models::list_models,
            models::install_model,
            models::remove_model,
            engine::translate_summary
        ])
        .run(context)
        .expect("OctSum Local");
}

pub use engine::transcribe_file;
pub use summary::generate;
pub fn has_model(root: &std::path::Path, id: &str) -> bool {
    models::installed(root, id).is_some()
}
pub fn check_url(input: &str) -> Result<(), String> {
    download::arguments(input, false).map(|_| ())
}
pub fn fetch_video(url: String, dir: &std::path::Path, captions: bool) -> Result<String, String> {
    download::run(url, captions, dir, Channel::new(|_| Ok(())))
}
pub use engine::transcribe;
