# OctSum Local CLI

[桌面版准备工作](../desktop/README.md) · [English](../../README_en.md)

本地命令行与桌面端共用下载、转录和推理代码。先按桌面版说明安装依赖、构建前端，并在桌面版中下载所需模型。进入 apps/cli 后运行以下命令。

Build the desktop frontend first. Install yt-dlp and FFmpeg on PATH. Use the desktop settings to install models, or set OCTSUM_MODELS_DIR to the model directory. From apps/cli run the following commands.

```sh
cargo test --locked
cargo build --locked
cargo run -- doctor --json
cargo run -- download "https://example.org/video.mp4" --dry-run
cargo run -- transcribe "video.mp4" --model qwen --language zh
cargo run -- summarize "transcript.vtt" --workspace "./output"
cargo run -- submit "https://example.org/video.mp4" --action summarize --model cohere --language en --dry-run
```

将示例链接替换为有权下载的视频地址，去掉 `--dry-run` 执行。可传入多个地址或文件，按顺序处理，遇错停止。默认每项写入下载目录下 OctSum 的独立子目录。可用 `summarize --stdin` 读入文本。默认提取原文长句，可设置 `OCTSUM_LOCAL_MODEL` 指向兼容的本地 GGUF 文件。命令行同步执行，任务独立于 GUI 队列。完整版的桌面控制命令和 Skill 协议不适用于此版本。

Replace the sample URLs and remove `--dry-run` to execute. Multiple inputs run sequentially until the first error. Each gets its own directory under Downloads/OctSum or the specified workspace. Use `summarize --stdin` for text input. The default summary extracts longer sentences. Set OCTSUM_LOCAL_MODEL to an absolute path to a compatible local GGUF for generation. The local CLI runs synchronously and does not control the desktop queue or implement the full edition’s Skill protocol.
