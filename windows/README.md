# Markdown Studio · Windows x64

这是基于 [Yukikazct/Markdown-Studio](https://github.com/Yukikazct/Markdown-Studio) 2.2.0 的 Windows 移植版。窗口、标签页、菜单、文件读写和打印对话框由 C++ 与 Win32 实现。程序运行时无需 Node.js、Electron 或单独安装 VC++ 运行库。

## 快速开始

- **直接运行**　双击 `Markdown Studio Native.exe` 使用轻量原生版，或双击 `Markdown Studio.exe` 使用完整版。如果拿到的是 ZIP，请先将文件解压到本地。
- **安装**　运行文件名以 `-setup.exe` 结尾的安装包。默认目录为 `%LOCALAPPDATA%\Programs\Markdown Studio`。安装程序为当前用户创建开始菜单入口，可选择将应用添加到 Markdown 文件的“打开方式”，保留现有默认应用。
- **打开文稿**　按 **Ctrl+O**，也可以把文件拖到窗口中。按 **Ctrl+N** 开始写新文稿，按 **Ctrl+S** 保存。在完整版选择「帮助 → 图文示例 · 读懂正态分布」可试用公式、插图、表格和流程图。
- **更新与卸载**　更新前请先保存并关闭所有窗口。安装版可从 Windows「设置 → 应用」中卸载。免安装版可在关闭后删除程序文件。两种方式均保留文稿和本地用户数据。

目标平台为 Windows 10 22H2 / Windows 11 x64，已在 Windows 11 x64 上验证。这是本地构建，未做 Authenticode 签名，首次运行可能收到 SmartScreen 提示。请核对来源和随附的 `SHA256SUMS.txt`。在程序目录中用 PowerShell 执行 `Get-FileHash '.\Markdown Studio.exe' -Algorithm SHA256` 可计算校验值。

### 两种编辑方式

**Markdown Studio Native.exe** 使用 Win32、Windows RichEdit 和 MD4C，整个启动及编辑过程无需 WebView2。打开文件时默认左侧编辑源码，右侧显示预览。支持阅读、分栏、多标签、标题和列表快捷键、章节跳转、查找替换、编码选择、草稿与历史版本。可在「文件」菜单中开启自动保存。

原生版显示图片的替代文字、公式和图表的源码。预览为只读，保存始终使用左侧的 Markdown 原文。大文稿会优先打开源码视图，预览上限为 8,388,608 个 UTF-16 代码单元。

**Markdown Studio.exe** 使用系统 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 加载内置的 CodeMirror、MathJax、KaTeX 和 Mermaid。支持写作、源码、阅读、分栏，以及文件树、图文排版、导出和打印。Windows 11 通常已带有 WebView2，建议使用最新 Evergreen 运行时。

完整版可以通过「文件 → 新建原生编辑窗口」打开轻量编辑器。如果 WebView2 不可用，应用会自动切换到原生编辑器。也可以执行以下命令直接使用原生模式。

```powershell
& '.\Markdown Studio.exe' --native
```

## 常用快捷键

| 操作 | 快捷键 |
| --- | --- |
| 打开文件 / 打开文件夹 | Ctrl+O / Ctrl+Alt+Shift+O |
| 新建标签 / 关闭标签 / 恢复关闭的文件 | Ctrl+T / Ctrl+W / Ctrl+Shift+T |
| 切换到下一个 / 上一个标签 | Ctrl+Tab / Ctrl+Shift+Tab |
| 保存 / 另存为 | Ctrl+S / Ctrl+Shift+S |
| 切换到源码 | Ctrl+/ |
| 阅读 / 分栏 | Ctrl+Shift+E / Ctrl+Shift+P |
| 查找 / 替换 / 文件夹搜索 | Ctrl+F / Ctrl+H / Ctrl+Shift+F |
| 切换侧边栏 / 跳到章节 | Ctrl+Shift+L / Ctrl+Shift+J |
| 粗体 / 斜体 / 超链接 | Ctrl+B / Ctrl+I / Ctrl+K |
| 插入图片 / 表格 / 公式块 | Ctrl+Alt+I / Ctrl+Alt+T / Ctrl+Alt+B |
| 导出 PDF / 打印 | Ctrl+Alt+P / Ctrl+P |
| 偏好设置 / 全屏 / 快速入门 | Ctrl+, / F11 / F1 |

文件夹搜索、侧边栏、插入表格对话框、导出、打印和偏好设置面板在完整版中提供。

## 文稿保护与隐私

- 新文稿默认使用 UTF-8 和 Windows 换行符 CRLF。已有文稿会保留编码、字节序标记和原有换行习惯。含有混合换行的文稿会尽量保留未修改行的换行符。
- 如发现乱码，请先用「文件 → 指定编码打开」，或在完整版中点击底部编码名称，选择 UTF-8、GB18030 / GBK、Big5 或 UTF-16 LE / BE。无法用原编码表示的新字符会阻止覆盖，可另存为 UTF-8 副本。
- 自动保存原文件默认关闭。手动保存会先检查磁盘文件是否被外部修改。检测到冲突时，建议另存一份再比较内容。自动保存遇到冲突会暂停覆盖。
- 免安装版与安装版默认共用 `%LOCALAPPDATA%\Markdown Studio`。其中 `Recovery` 为恢复草稿，`Versions` 为历史版本，`preferences.json` 为偏好和最近打开记录，`WebView2` 为编辑组件的本地数据。草稿与历史包含文稿明文，请妥善保管。
- 意外退出后可从「文件 → 恢复草稿」查看副本。对不超过 12 MiB 的已保存文稿，开启历史记录时最多保留 10 份本地历史。恢复后先确认内容，再选择保存位置。
- 远程图片默认关闭。已保存文稿中粘贴的图像通常位于旁边的 `文稿名.assets` 目录，请与文稿一起备份。跨目录另存时，完整版可以复制引用的本地图片并更新副本里的相对路径。

## 导出

从「文件 → 导出」选择 PDF、HTML、PNG 或 TXT。单张 PNG 最大高度为 16,000 像素，长文推荐 PDF。Word、EPUB、OpenDocument 和 LaTeX 需要另装 [Pandoc](https://pandoc.org/installing.html)，将 `pandoc.exe` 放在默认安装目录或加入 PATH 后重新启动应用。

## 从源码构建

在包含本移植代码的仓库根目录打开 PowerShell。需要 x64 Windows、Node.js 22.14 或更高版本、npm、Visual Studio 2022 或更新版本的“使用 C++ 的桌面开发”工作负载、Windows 11 SDK 和 CMake 3.24 或更高版本。首次构建需要联网获取依赖。构建脚本会按固定版本和 SHA-256 校验下载的 WebView2 SDK、MD4C、nlohmann/json 和 NSIS。

```powershell
npm ci --ignore-scripts --no-fund --no-audit
npm run build:win
npm test
npm run test:win
npm run dist:win
```

- `npm run start:win` 构建并启动应用。Visual Studio 解决方案和可执行文件位于 `windows/build/x64`，主程序在其 `Release` 目录。
- `test:win` 包括 C++ 单元测试、正式版启动测试和隔离的桌面交互测试。桌面测试需要图形会话和 WebView2。已安装 Pandoc 时还会验证四种可选格式。测试使用临时文稿和独立配置目录。
- `dist:win` 重新构建并执行 Windows 测试，再生成 `dist/版本号/windows` 下的两个程序、免安装 ZIP、当前用户安装包和 SHA-256 清单。测试用程序不会打包。
- `npm run verify:win` 可单独校验成品并启动解压后的两个程序。若已安装 7-Zip，可设置环境变量 `STUDIO_7Z` 指向 `7z.exe`，在不执行安装程序的情况下核对安装包内的文件。

## 许可

Copyright (c) 2026 Yukikazct。基于 MIT + No Capture License 1.1（`LicenseRef-MITNC-1.1`）。完整许可和第三方声明见随附的 `LICENSE.txt` 与 `THIRD_PARTY_NOTICES.txt`。安装版另附 NSIS 许可。
