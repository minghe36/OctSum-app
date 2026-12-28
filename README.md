# OctSum 章鱼总结 APP

## 十倍课程视频学习效率，看得快、记得住、随时随地查

使用超省钱 / 总结很到位 / 多端随时看 / 专属学习 Agent

- 批量视频下载神器，支持 500+视频网站
- 视频一键可视化总结、脑图、截帧、结构图、各类图解...
- 小章鱼 Agent：知识库智能问答、搜索、生图解、表格、文章、测试题...（可绑定 Codex 等 Agent）
- 闪卡系统：一键生成闪卡、快速复习视频知识

开源的AI视频总结软件、AI视频笔记软件、视频下载器，批量总结收藏夹、合集、播放列表、分 P视频，支持 Windows 和 mac 开箱即用。

带有历时 1 年深度优化的本地模型执行引擎，只使用当前最先进的开源模型，准确率高、词语级对齐、执行速度快、稳定性好，区别于其他 whisper 套壳软件。

粘贴 B 站或 YouTube 视频链接，或导入本地音视频，就能把内容转成逐字稿，再生成带时间戳的总结、脑图等。

手机端开发中，后续可以实现在手机上浏览视频、总结，一键转录、总结、翻译。

<p align="center">
  <a href="https://www.octsum.com">访问官网</a> ·
  <a href="https://github.com/minghe36/OctSum-app/releases/latest">下载安装包</a> ·
  <a href="./changelog/desktop">更新日志</a> ·
  <a href="https://www.bilibili.com/video/BV1tVWm6GEuG">视频教程</a> ·
  <a href="https://www.octsum.com/guide/">文字教程</a> ·
  <a href="./README_en.md">EN</a>
</p>

下载软件后，到[官网](https://www.octsum.com/) 免费领取下永久使用激活码，激活软件后即可全功能使用。

总结案例可以看 [章鱼视频课](https://www.octsum.com/course/yc)。

![章鱼总结桌面端界面](./image/octsum-index-16.png)

## 主要功能

### 下载、转录与总结

- **一键下载、转录和总结**。粘贴 B 站或 YouTube 视频链接，在同一个任务里完成下载、生成逐字稿和总结。
- **同步视频收藏夹**。把 B 站、YouTube 和快手的收藏夹同步到章鱼总结，集中浏览并选择要处理的视频。
- **本地转录**。可选用客户端提供的所有本地转录模型，将音视频转成逐字稿，并可按需开启说话人识别。
- **远程转录**。可在客户端选择可用的在线转录模型。
- **一键 AI 总结**。把逐字稿整理成带时间戳的章节总结，方便浏览要点并跳回对应片段。
- **字幕翻译与双语字幕**。翻译视频字幕，对照查看原文和译文。

![章鱼总结的 B 站收藏夹同步与视频列表](./image/favorites.webp)

### 闪卡系统

**一键生成视频闪卡**。看完一节课，用选择题、判断题和填空题测一测自己掌握了哪些知识点。答题后可以查看参考答案和解析，没弄懂的地方，点击时间戳就能回看老师的讲解。

![视频闪卡的答题结果、参考答案和原片回看入口](./image/flashcard-practice_1x.webp)

**按视频复习，集中练习错题**。每个视频对应一个卡组，可以挑一节课单独复习，也可以打开错题本重做答错的题。学习趋势会显示近 7 天的练习量和答对情况。

![闪卡复习页中的近 7 天学习趋势、今日复习、错题本和视频卡组](./image/flashcard-review_1x.webp)

### 小章鱼 Agent

**边看边问，回到原片核对**。遇到没听懂的概念，可以直接问小章鱼「老师用了什么例子来解释这个概念？」点击回答中的时间戳，就能跳到对应的视频片段。

![小章鱼 Agent 回答视频问题并标出可跳转的时间戳](./image/agent-qa_1x.webp)

**跨视频对比，整理学习资料**。可以搜索整个视频知识库，也可以选中多节课一起提问。比如「把这三节课提到的方法整理成表格，对比各自的适用场景」。还可以让小章鱼根据课程内容生成图解、文章或测试题。

![小章鱼 Agent 生成的对比表格和知识库视频选择界面](./image/agent-library_1x.webp)

### 视频检索、整理与导出

- **本地向量数据库**。在本机建立视频内容的检索索引。
- **语义搜索视频片段**。可以用自然语言描述想找的内容，也可以描述画面来查找相关片段。
- **自动抽取关键帧**。从视频中提取代表性画面，方便浏览和定位内容。
- **高亮片段**。标记值得回看或剪出的片段，方便后续整理。
- **批量操作**。一次选择多个条目进行处理，减少逐个操作。
- **导出文档或视频片段**。把处理结果导出为文档，也可以单独导出选中的视频片段。

![章鱼总结的全局搜索与视频内容检索结果](./image/search.webp)

![章鱼总结的文档导出设置](./image/export-summary.webp)

### 浏览器扩展与自动化

- **章鱼总结浏览器插件**。在 Chrome 或 Edge 中把正在浏览的视频发送到桌面应用处理。
- **命令行工具**。通过 `octsum` 提交下载、转录或总结任务，也可以读取已有任务结果。
- **章鱼总结 Skill**。让支持 Skill 的 AI 助手通过 CLI 提交任务和读取结果。[OctSum Skill 使用说明](./skills/octsum-skill/SKILL.md)


## 历时 1 年深度优化的本地模型执行引擎

Windows 带有 CUDA 显卡加速引擎，MAC Metal+并发优化，不是简单的套壳软件，可能市面上运行 qwen3-asr-1.7B 模型最快的软件

快：本地转录3分钟视频（使用qwen3-asr-1.7B-章鱼优化版模型），mac mini m4 16G 20 秒内完成，Windows 5060 显卡 32 秒

准：识别准确率 汉语 96%、英语 97%、日语 94%

齐：自研词语级对齐算法，词语音频对齐率98%

支持任意长度的音视频转录，目前测试最长视频是 4 小时，2 小时的文件mac 耗时仅需 6 分钟，Windows i5 5060显卡 仅需 10 分钟

支持 中文、英文、日语、韩语、葡萄牙语、西班牙语、阿拉伯语、意大利语、德语、法语、印地语、泰语、越南语、印尼语、俄语、菲律宾语、土耳其语

自带说话人识别，分割准确率 95%

![本地转录、音频活动检测、翻译和说话人识别模型列表](./image/engine-models_1x.webp)

## 使用场景

- **复习网课和教程**。把 B 站课程或 YouTube 教程转成章节笔记。复习时先看要点，再按时间戳回到讲解、例题或操作演示。
- **快速浏览长视频**。遇到一两个小时的讲座、直播回放或评测视频，先看章节总结，挑出和自己问题有关的部分，再跳到对应片段细看。
- **整理播客和访谈**。导入录音或视频，开启说话人识别。先从总结里找出值得记录的观点，再对照逐字稿和原音核对是谁说的、原话是什么。
- **阅读外语视频**。先转录并翻译字幕，再结合章节总结浏览内容。碰到不熟悉的术语，可以跳回原视频，结合画面和上下文理解。

## 下载与使用

从 [GitHub Releases](https://github.com/minghe36/OctSum-app/releases/latest) 下载对应的桌面安装包。macOS Apple Silicon 选择 `.dmg`，Windows x64 选择 `-setup.exe`。

1. 打开章鱼总结，在首页粘贴视频链接，或导入本地音视频。
2. 选择总结，等待转录和总结完成。
3. 打开结果，查看章节总结、逐字稿和对应的视频片段。

![章鱼总结首页的视频链接输入与一键总结入口](./image/home-download.webp)

本地转录需要先下载模型。使用在线 AI 功能时，费用以客户端显示为准。

## 浏览器扩展、CLI 与 Skill

下面的操作适用于 **[桌面完整版](https://github.com/minghe36/OctSum-app/releases/latest)**。第一次使用，请先启动应用，创建或打开一个项目空间，确认能在应用内下载视频。使用本仓库的 **[精简版源码](./apps/desktop/README.md)** 时，直接在窗口粘贴链接即可，无需安装以下组件。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 浏览视频时直接下载或总结 | [安装浏览器扩展](#安装浏览器扩展) |
| 批量处理链接或导出结果 | [使用命令行](#使用命令行) |
| 让 AI 助手查找、整理视频笔记 | [配置技能包](#配置技能包) |

### 安装浏览器扩展

1. 在章鱼总结中打开 **设置 → 浏览器扩展 → 下载浏览器插件**。如果拿到的是 ZIP，先解压到长期保留的目录。
2. 在 Chrome 打开 `chrome://extensions`，在 Edge 打开 `edge://extensions`。开启「开发者模式」，选择「加载已解压的扩展程序」，选中直接包含 `manifest.json` 的文件夹。
3. 回到桌面应用，点击 **打开指南 → 启用浏览器连接**。在浏览器工具栏打开扩展，点击「重新检测」确认已连接。
4. 打开 B 站或 YouTube 视频，点击扩展图标，在「保存到」选择项目空间。首次使用建议先下载一个视频。需要笔记时再选择转录和总结，确认转录方式与费用后提交。
5. 在扩展的最近任务或桌面应用的「任务队列」查看进度。完成后点击「在客户端打开」，核对视频和结果。

**需要 YouTube 登录时**，先在普通浏览器窗口登录 YouTube 并打开视频。在扩展里点击「连接 YouTube 到应用」，确认授权。回到 **设置 → 视频下载 → 登录 Cookie** 选择同一浏览器，再重试原任务。登录失效后重新同步。请勿把 Cookie 发到聊天或公开 Issue。

**扩展一直未连接时**，确认桌面应用已启动、扩展目录没有被移动，再重新启用浏览器连接。已安装 CLI 的用户也可运行 `octsum browser install`。如果「保存到」为空，先创建项目空间并刷新扩展。

### 使用命令行

在 **设置 → 命令行工具与 skill → 命令行工具** 中安装 CLI。重新打开终端，依次检查版本、运行环境和项目空间。

```sh
octsum -v
octsum doctor --json
octsum workspace list --json
```

找不到命令时，先用设置中显示的安装路径验证。macOS 可执行 `"$HOME/.local/bin/octsum" -v`，Windows PowerShell 可执行 `& "$HOME/.local/bin/octsum.cmd" -v`。如果仍然失败，在设置里重新安装并重启终端或 AI 助手。

**先预览，再提交。** 将下面的视频地址换成你有权下载的视频。若有多个空间，请在命令中追加 `--workspace "项目空间的绝对路径"`，后续查询沿用同一空间。

```sh
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action download --dry-run --json
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action download --json
```

第一条只检查参数，第二条创建任务。批量处理时，每个链接提交一次，保存返回的任务 ID。将下方的 `TASK_ID` 换成实际 ID。

```sh
octsum task wait TASK_ID --timeout 30 --json
octsum task result TASK_ID --json
octsum open --task TASK_ID --json
```

等待超时后继续查询原任务，避免重复提交。只下载视频不会生成文稿或总结。

**需要自动转录和总结时**，下面的示例会使用远程转录和 AI 总结。先执行带 `--dry-run` 的预览，确认空间、模型和费用后才去掉 `--dry-run`。如已下载视频，亦可在桌面应用内打开已有文件并选择「总结」。

```sh
octsum submit "https://www.bilibili.com/video/BV13eH46nEuC/" --action summarize --transcription remote --allow-paid --dry-run --json
```

**读取和导出**。将 `video.mp4` 替换为任务结果中的媒体相对路径。导出时指定一个尚不存在的文件名。

```sh
octsum transcript show "video.mp4" --offset 0 --limit 100 --json
octsum summary show "video.mp4" --json
octsum summary export "video.mp4" --format md --output "notes.md" --json
octsum transcript export "video.mp4" --format srt --output "captions.srt" --json
```

更多参数见 [CLI 命令与返回值](./skills/octsum-skill/references/cli-contract.md)。可用 `octsum --help` 核对当前版本支持的操作。

### 配置技能包

1. 先按上节安装 CLI，确认 AI 助手所在的终端能运行 `octsum doctor --json`。只用技能包处理已有文稿时，无需安装浏览器扩展。
2. 在 **设置 → 命令行工具与 skill → AI 技能包** 复制目录路径，或使用仓库中的 [octsum-skill](./skills/octsum-skill)。保留整个目录，包括 `SKILL.md` 和 `references/`。
3. 在助手的技能管理界面导入该目录。使用 Codex 时，也可以把目录复制到 `~/.agents/skills/octsum-skill/`，确保下一层直接包含 `SKILL.md`。重新启动助手并新建会话。
4. 先用只读任务验证连接，再尝试下载。将示例中的项目空间、文件名或链接换成你自己的。

> 使用 octsum-skill，列出我的项目空间，读取「课程」空间中「第一课.mp4」已有的总结，整理成三条复习笔记。如果没有总结就告诉我，不要创建任务。

> 使用 octsum-skill，把以下三个视频下载到「课程」空间。只下载，不转录、不总结。完成后列出每个任务的状态和保存路径。

> 用 octsum-skill 总结这段视频，先展示处理方案和可能产生的费用，等我确认再执行。完成后导出 Markdown 笔记和 SRT 字幕。

如果助手没有识别技能，检查是否多套了一层文件夹。如果能识别技能但找不到 CLI，重启助手并检查它的 PATH。任务已提交但没有笔记时，先检查任务阶段和实际结果。选择本地转录后，完整版的在线 AI 总结仍可能产生费用。

[技能包说明](./skills/octsum-skill/SKILL.md) · [反馈问题](https://github.com/minghe36/OctSum-app/issues)

## Star History

<a href="https://www.star-history.com/?type=date&repos=minghe36%2FOctSum-app">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=minghe36/OctSum-app&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=minghe36/OctSum-app&type=date&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=minghe36/OctSum-app&type=date&legend=top-left" />
  </picture>
</a>
