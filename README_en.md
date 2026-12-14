# OctSum

[Local CLI source and usage](./apps/cli/README.md)

OctSum is an open-source desktop video downloader and note-taking app for Windows and macOS. Paste several video links, download them in a batch, and turn speech into notes you can check against the original recording.

<p align="center">
  <a href="./README.md">简体中文</a> ·
  <a href="https://www.octsum.com/en">Website</a> ·
  <a href="https://github.com/minghe36/OctSum-app/releases/latest">Downloads</a> ·
  <a href="./changelog/desktop">Release notes</a> ·
  <a href="./apps/desktop/README.md">Local edition</a>
</p>

## Choose your edition

| | Desktop release | OctSum Local |
| --- | --- | --- |
| Get started | Install a package from Releases | Build the source in [apps/desktop](./apps/desktop) |
| Input | Video links, favorites and local media | One video URL per line or a pasted transcript |
| Summaries | Chapters, key points and visual notes | Extractive notes or a local GGUF language model |
| Automation | Browser extension, CLI and AI skill | In-app task queue |
| Network | Online AI features may incur charges | Downloads media and model files. Inference runs locally. |

## Desktop release

1. Download the Windows x64 installer or the Apple Silicon disk image from [Releases](https://github.com/minghe36/OctSum-app/releases/latest). Open OctSum and create a workspace. If prompted for activation, visit the [website](https://www.octsum.com/en).
2. Paste a Bilibili or YouTube link, or import an audio or video file. Start with a short recording you have permission to process.
3. To transcribe locally, download a speech model in Settings. Choose the transcription method and review the cost of any online summary before submitting.
4. Check the task queue. When the job finishes, open the summary and select a chapter timestamp to hear the original passage.

![Desktop workspace with video, transcript and summary](./image/app_0.5x.webp)

### Batch downloads

Sync a favorites folder or playlist, select the videos you want, and submit them together. Check individual tasks for sign-in requirements or unavailable videos.

![Selecting favorites to process](./image/favorites.webp)

### Review and export notes

Read the overview first, then use chapter titles, screenshots and timestamps to locate an explanation. Search the library for a term from the transcript or describe a scene. For a lecture, export the relevant chapters and key points as Markdown. For an interview, keep an SRT transcript alongside the recording.

![Searching the video library](./image/search.webp)

![Choosing summary sections for export](./image/export-summary.webp)

## Browser extension

1. Open **Settings → Browser extension** in the desktop release. Download the extension and extract the ZIP if necessary.
2. Visit `chrome://extensions` or `edge://extensions`. Enable developer mode, click **Load unpacked**, and choose the folder containing `manifest.json`. Keep the folder in place.
3. In the desktop app, open the installation guide and enable the browser connection. Open the extension and check its connection status.
4. On a video page, choose a destination workspace and select the operation. Review any costs, submit the task, then open the result in OctSum.

If no workspace appears, create one in the app and refresh the extension. If the connection fails after moving the app, enable the connection again or run `octsum browser install` with the CLI installed.

For videos requiring sign-in, open YouTube in a regular browser window, sign in, and use the extension’s YouTube connection option. Select the same browser in the app’s download settings. Keep login cookies private.

## Command line

Install the CLI under **Settings → Command line tools and skill**, reopen your terminal, and check the installation.

```sh
octsum -v
octsum doctor --json
octsum workspace list --json
```

If the command is missing, try `"$HOME/.local/bin/octsum" -v` on macOS or `& "$HOME/.local/bin/octsum.cmd" -v` in PowerShell. Restart the terminal after reinstalling the CLI.

Replace the example URL with your own. When using multiple workspaces, append `--workspace "absolute workspace path"` to each task and result command.

```sh
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action download --dry-run --json
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action download --json
```

The first command previews the request. The second queues a download. Save each returned task ID and substitute it for `TASK_ID` below. If the wait times out, check the existing task again.

```sh
octsum task wait TASK_ID --timeout 30 --json
octsum task result TASK_ID --json
octsum open --task TASK_ID --json
```

A download alone produces no notes. The following preview includes paid remote transcription and summarization. Remove `--dry-run` only after checking the workspace and accepting the cost.

```sh
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action summarize --transcription remote --allow-paid --dry-run --json
```

For completed results, replace `video.mp4` with the workspace-relative media path. Choose new output filenames.

```sh
octsum transcript show "video.mp4" --offset 0 --limit 100 --json
octsum summary show "video.mp4" --json
octsum summary export "video.mp4" --format md --output "notes.md" --json
octsum transcript export "video.mp4" --format srt --output "captions.srt" --json
```

See the [CLI reference](./skills/octsum-skill/references/cli-contract.md) for response fields, retries and Windows examples.

## AI skill

1. Verify the CLI works in the AI assistant’s own terminal.
2. Copy the skill path shown in desktop settings or use the [octsum-skill directory](./skills/octsum-skill). Import the entire folder, including `SKILL.md` and `references/`. For Codex, place it under `~/.agents/skills/octsum-skill/`.
3. Start a new session. Try a read-only request before submitting new tasks.

> Use octsum-skill to list my workspaces. Find the existing summary for lecture.mp4 in Courses and turn it into three revision questions. If the summary is missing, stop without creating a task.

> Download these three links into Courses. Skip transcription and summarization. Report each task ID and local file path.

> Preview the cost of summarizing this interview. Wait for approval before submitting, then export the notes and subtitles.

## Build OctSum Local

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Rust, Node.js 22.12+, pnpm, yt-dlp and FFmpeg. Run these commands from the repository root.

```sh
cd apps/desktop
pnpm install --frozen-lockfile
pnpm start
```

The source includes the Apple Silicon Metal and Windows x64 Vulkan engines. Open **Local models**, download Qwen3-ASR 0.6B or Cohere Transcribe 2, and choose the audio language. Install the matching Chinese or English alignment model to save word timings. Index-Translate-2B adds local translation of the summary.

Paste one URL per line and click **Download & summarize**. With no ASR model selected, the app uses available platform captions. You can also paste a transcript and choose **Summarize text**. Files are saved in the OctSum folder under Downloads. Pausing the queue lets the active job finish.

By default, the app selects key passages from the transcript. To generate a summary from those passages, set `OCTSUM_LOCAL_MODEL` to the absolute path of a compatible local GGUF language model before launching. See the [local guide](./apps/desktop/README.md) for limits and tests.

## Feedback and licensing

[Report an issue](https://github.com/minghe36/OctSum-app/issues) with your OS, app version and steps to reproduce it. Remove credentials, cookies and private links first.

[Apache License 2.0](./LICENSE). Bundled components and separately downloaded models have their own license terms.
