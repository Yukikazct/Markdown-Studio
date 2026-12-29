<p align="center">
  <img src="assets/studio.png" width="104" alt="Markdown Studio 图标">
</p>

<h1 align="center">Markdown Studio</h1>

<p align="center">在 Windows 和 Mac 上直接读写 Markdown，离线排版中文长文、数学公式和图表。</p>

<p align="center">
  <a href="windows/README.md"><strong>Windows x64 版</strong></a> ·
  <a href="https://github.com/Yukikazct/Markdown-Studio/releases/latest"><strong>下载 macOS 版</strong></a> ·
  <a href="docs/使用说明.md">使用说明</a> ·
  <a href="docs/开发与验收.md">开发与验收</a> ·
  <a href="docs/split.png">分栏截图</a> ·
  <a href="示例/读懂正态分布.md">示例文稿</a> ·
  <a href="LICENSE">MITNC-1.1</a>
</p>

![Windows 版的章节大纲、可编辑公式和表格](docs/windows-writing.png)

## Windows x64

本分支基于 2.2.0 增加 Windows 原生桌面程序。窗口、菜单、标签页和文件操作使用 C++ / Win32。两种版本都能离线编辑，无需安装 Electron 或 Node.js。

- **轻量原生版**　`Markdown Studio Native.exe` 使用系统 RichEdit 和 MD4C 提供源码编辑、阅读和分栏预览，无需 WebView2。[查看原生版截图](docs/windows-native.png)
- **完整版**　`Markdown Studio.exe` 用系统 WebView2 呈现内置的排版编辑器，支持离线公式、图表和多格式导出。[查看分栏截图](docs/windows-split.png)

按 **Ctrl+O** 选择文稿，**Ctrl+/** 切换源码，**Ctrl+Shift+P** 打开分栏。详见 [Windows 使用与构建说明](windows/README.md)。

在已安装 Visual Studio C++ 桌面开发工具、CMake 和 Node.js 的 Windows 电脑上，从本分支的仓库根目录执行以下命令即可生成 EXE、免安装 ZIP 和用户级安装程序。

```powershell
npm ci --ignore-scripts
npm run dist:win
```

## 2.2.0 的变化

- 复制为 Markdown 或 HTML 只取明确选中的内容。编辑菜单提供独立的全文复制命令。
- 点击状态栏的编码名称，可以在原窗口重读 Big5、GB18030 和 Unicode 文稿。
- 写作、源码、阅读和分栏按章节与段落定位。分栏编辑普通正文时只刷新相关内容。
- 跨目录另存可自动复制被引用的本地图片，并更新副本里的相对路径。

## macOS 安装

当前源码版本为 **2.2.0**，适用于 **Apple Silicon Mac**，下载版本以发布页面为准。在 [Releases](https://github.com/Yukikazct/Markdown-Studio/releases/latest) 下载 DMG，打开后把 Markdown Studio 拖到「应用程序」。也可以下载应用 ZIP 并解压。

应用使用本地 ad hoc 签名，未经过 Apple Developer ID 签名和公证。macOS 首次打开时可能出现安全提示。请核对下载来源和发布页提供的 SHA-256 校验值。

打开应用后，按 **⌘ O** 选择本地文件，或在「帮助 → 图文示例 · 读懂正态分布」中试写一篇包含表格、公式和流程图的文稿。

## 写作与阅读

- **原位编辑**　直接在排版后的正文中写作。点击公式、代码块或表格单元格进行修改，随时切回 Markdown 源码。
- **长文导航**　大纲支持筛选、折叠和章节书签。按标题或行号快跳，重新打开时可恢复阅读位置。单独一行写入 `[TOC]` 生成文内目录。
- **中文排版**　控制中英文间距、行距和版心宽度，查看正文汉字数、英文单词数和预计阅读时间。
- **数学与图表**　内置离线 MathJax、KaTeX 和 Mermaid。简单独立公式支持 `\label`、`\tag`、`\ref` 和 `\eqref`。
- **本地文件**　支持文件树、文件夹搜索、标签页、草稿恢复、历史版本以及外部修改提示。

![阅读模式中的本地插图、公式引用与章节导航](docs/reading.png)

| 操作 | 快捷键 |
| --- | --- |
| 保存文稿 | ⌘ S |
| 复制选区为 Markdown / HTML | ⇧ ⌘ C 或 ⌥ ⇧ ⌘ C |
| 切换源码 / 阅读 | ⌘ / 或 ⇧ ⌘ E |
| 跳转到章节或行号 | ⇧ ⌘ J |
| 添加或取消章节书签 | ⇧ ⌘ B |
| 显示或隐藏侧边栏 | ⇧ ⌘ L |
| 查找 / 查找替换 | ⌘ F 或 ⌥ ⌘ F |
| 偏好设置 | ⌘ , |

## 文件与导出

文稿保存在你选定的位置。自动保存原文件和远程图片默认关闭。应用会在本机暂存未保存的修改，意外退出后可从「文件 → 恢复草稿」打开副本。支持 UTF-8、带字节序标记的 UTF-16，以及手动选择 GB18030 和 Big5。详见[文件保护与隐私](docs/使用说明.md#文稿保护与隐私)。

PDF、HTML、PNG 和 TXT 可直接导出。Word、EPUB、OpenDocument 和 LaTeX 导出需要本机安装 [Pandoc](https://pandoc.org/installing.html)。

## macOS 从源码运行

开发及打包在 macOS 上进行。需要 Node.js 22.14 或更高版本和 npm，已在 Node.js 24 上验证。

```sh
git clone https://github.com/Yukikazct/Markdown-Studio.git
cd Markdown-Studio
npm ci
npm start
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 验证编码、写入保护、解析、公式引用与章节结构 |
| `npm run check` | 运行单元测试与 Electron 桌面交互测试 |
| `npm run dist` | 构建 Apple Silicon 应用、DMG 和 ZIP |
| `npm run verify` | 挂载 DMG、解压 ZIP，验证签名、许可证和成品交互 |
| `node tests/finder.cjs` | 通过 macOS Launch Services 测试两轮打开和退出 |
| `npm run benchmark`、`npm run stress` | 在本机打包版上验证 54 万字符基准和双倍篇幅压力样本 |

桌面测试需要可用的 macOS 图形会话。完整导出测试还需要 Pandoc、Poppler 的 `pdftotext` 和系统自带的 `unzip`。交互测试使用独立的临时文稿与应用数据目录。

## 许可

Copyright © 2026 [Yukikazct](https://github.com/Yukikazct)

本项目原创内容采用 [MIT + No Capture License 1.1](LICENSE)（`LicenseRef-MITNC-1.1`）。该许可允许未被排除的个人和组织在遵守条款的前提下使用、修改、分发和商用。它属于源码可用许可，包含针对特定主体和用途的限制。详细条款以 [LICENSE](LICENSE) 为准，版本来源见 [the-shop/mitnc v1.1](https://github.com/the-shop/mitnc/tree/v1.1)。

第三方组件保留各自的许可证。Windows 版随附 `LICENSE.txt` 和 `THIRD_PARTY_NOTICES.txt`。macOS 应用包的 `Contents/Resources` 中附有项目许可证、第三方声明以及 Electron 和 Chromium 的许可文件。
