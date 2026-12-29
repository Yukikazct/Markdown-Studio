# Markdown Studio · Windows x64

**2.3.0 测试版**　用 Windows 在本机检查 Word 作业，整理文字、公式和表格，按课程要求交付。窗口、标签页、菜单、文件读写和打印对话框由 C++ 与 Win32 实现。运行时无需 Node.js、Electron 或单独安装 VC++ 运行库。[项目源码](https://github.com/Yukikazct/Markdown-Studio/tree/windows-native)

## 先试一次

请解压 ZIP，运行 `Markdown Studio.exe`。在开始页选「作业排版示例」，或者从「帮助 → 作业排版示例」打开。示例含虚构数据、1 张表格和 4 个公式。按以下顺序试用。

1. 在「老师要求」粘贴下面这条模拟通知，点击「识别要求」，核对勾选项后应用。
2. 在「提交检查」查看还差的字数。点击条目回到文稿，按 **Ctrl+Alt+E** 可再次打开检查窗口。
3. 选「Word + PDF」并导出作业包。解压以后，在 Word 中双击公式试着修改。示例故意低于通知规定的字数，允许在确认后导出。

> 正文楷体小四，固定行距 22 磅，首行缩进 2 字符。一级标题小三号黑体。A4 纸，上下各 2.5 cm，左右各 3 cm。正文 300 至 600 字。按学号_姓名_题目命名，提交 Word 和 PDF。

## 三种使用方式

### 已有 Word 作业

从开始页选「检查 Word」，或按 **Ctrl+Alt+W**。可直接把一份 .docx 拖进窗口。先检查占位符、部分对话残留、批注与修订，再粘贴通知，或读取另一份 Word 样稿、本机课程方案、.mdcourse 文件进行对照。

展开「在原文中定位」，点击段落开头复制文字，在 Word 中按 **Ctrl+F** 查找。保存修改后，重新选择文件复查。复制整份清单时不附带原文片段或文件名。

- 只读打开最大 32 MB 的未加密 .docx，正文 XML 上限 8 MB，普通段落最多 16,000 段。旧版 .doc 请先另存为 .docx。检查不会改写 Word 文件、执行宏、获取远程资源或把文件添加到应用的最近记录。
- 只读取普通段落、样式和主题中的部分信息。每段用最长文字片段估计字体与字号。表格、文本框、内容控件和页眉页脚不在正文对照范围内。多节文档只比较最后一节的纸张与页边距。未能确认的设置需手动检查。
- 如拿到单文件「Word交稿检查-离线体验.html」，可用新版 Edge 或 Chrome 直接打开，断网也可检查已有的 Word。选「用统计作业试一次」，再选「查看修改稿」，对比同一条模拟通知下的两份虚构作业。可以下载当前样稿，在 Word 中检查实际效果。该文件不提供文稿编辑和排版导出功能。

### 已有 AI 回答或 Markdown

在开始页按 **Ctrl+V**，或在编辑器按 **Ctrl+Alt+V** 后主动粘贴。优先使用来源平台的「复制 Markdown」。普通网页复制会尝试恢复富文本表格和带 TeX 注释的公式，仍可选择纯文本。确认后可先编辑，或直接进入检查。应用不会自动读取剪贴板或调用 AI 服务。

在「排版设置」调整正文、标题和纸张，或点击「读取 Word 样稿」。只提取能识别的样式和页面参数，不能复制封面、校徽、批注或页眉。字体需在本机可用。一个独立的一级标题会作为文稿题目，其下的二级标题作为一级章节。

在「老师要求」粘贴群通知，核对程序所识别的条件。可编辑正文的字数上下限、编号文献下限、章节、文件名和交付格式。规则只能识别常见表述。材料真实性、引用规范、课程 AI 政策、查重结果及实际分页需自行核实。可能存在漏报或误报。

点击「保存为课程方案」可保留最多 24 个本机方案。用「导出方案」生成 .mdcourse，其他同学可从「导入方案」复用。文件只保存排版和检查条件，不含通知原文、课程名、姓名、学号、文稿路径或正文。命名字段中的个人信息只作用于当前导出文件名。

### 从提纲起草

开始页提供课程论文、实验报告、编程作业、读书报告、课堂笔记、社会实践报告、开题报告和小组项目。标题及个人信息可以留空，填写的内容会写入文稿和本机草稿。完整版按 **F4** 跳到下一处待填项。提纲是通用写作提示，请按院系要求调整。

## 快速开始

- **直接运行**　双击 `Markdown Studio.exe` 使用完整版。仅需轻量 Markdown 编辑时，可运行 `Markdown Studio Native.exe`。
- **安装**　运行文件名以 `-setup.exe` 结尾的安装包。默认目录为 `%LOCALAPPDATA%\Programs\Markdown Studio`。安装程序为当前用户创建开始菜单入口，可选择将应用添加到 Markdown 文件的“打开方式”，保留现有默认应用。
- **打开文稿**　按 **Ctrl+O**，也可以把文件拖到窗口中。按 **Ctrl+N** 开始写新文稿，按 **Ctrl+S** 保存。在完整版选择「帮助 → 图文示例 · 读懂正态分布」可试用公式、插图、表格和流程图。
- **更新与卸载**　更新前请先保存并关闭所有窗口。安装器先暂存整套文件，替换遇到错误时尝试恢复旧版，已安装新版时会阻止降级。安装版可从 Windows「设置 → 应用」中卸载。免安装版可在关闭后移除程序文件。两种方式均保留文稿和本地用户数据。

目标平台为 Windows 10 22H2 / Windows 11 x64，已在 Windows 11 x64 上验证。本分支默认生成未做 Authenticode 签名的测试包，首次运行可能收到 SmartScreen 提示。请核对来源和发布者提供的 `SHA256SUMS.txt`。在程序目录中用 PowerShell 执行 `Get-FileHash '.\Markdown Studio.exe' -Algorithm SHA256` 可计算校验值。校验值用于比较文件是否一致，不能认证发布者身份。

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
| 开始与作业模板 / 下一处待填写提示 | Ctrl+Alt+N / F4 |
| 粘贴 AI 回答 / 检查已有 Word | Ctrl+Alt+V / Ctrl+Alt+W |
| 排版与提交 | Ctrl+Alt+E |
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
- 「已暂存草稿」表示应用确认写入了本机恢复副本。请按 Ctrl+S 保存正式文件。在恢复窗口中先比较恢复副本、历史和磁盘内容，再选择恢复到新标签页。课堂机房等共享电脑上请注意本地隐私，清空最近记录不会同时清空草稿和历史版本。
- 免安装版与安装版默认共用 `%LOCALAPPDATA%\Markdown Studio`。其中 `Recovery` 为恢复草稿，`Versions` 为历史版本，`preferences.json` 为偏好和最近打开记录，`WebView2` 为编辑组件的本地数据。草稿与历史包含文稿明文，请妥善保管。
- 意外退出后可从「文件 → 恢复草稿」查看副本。对不超过 12 MiB 的已保存文稿，开启历史记录时最多保留 10 份本地历史。恢复后先确认内容，再选择保存位置。
- 远程图片默认关闭。已保存文稿中粘贴的图像通常位于旁边的 `文稿名.assets` 目录，请与文稿一起备份。跨目录另存时，完整版可以复制引用的本地图片并更新副本里的相对路径。

## 导出

完整版直接生成 Word、PDF、双文件 ZIP、HTML、PNG 和 TXT。编辑中的 Markdown 原稿保持不变。Word 输出包含可编辑表格和常见 Office 数学公式，少数复杂公式会提示改用图像或原文。Word 与 PDF 分别排版，连续预览仅供参考。字体替换、表格宽度和复杂公式都会影响最终分页。建议打开成品核对后提交。若老师要求单独上传两份文件，请先解压 ZIP。

单张 PNG 最大高度为 16,000 像素，长文推荐 PDF。EPUB、OpenDocument、LaTeX 和可选的第二种 Word 转换方式需要另装 [Pandoc](https://pandoc.org/installing.html)，将 `pandoc.exe` 放在默认安装目录或加入 PATH 后重新启动应用。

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
- `test:win` 包括 C++ 单元测试、正式版启动测试和隔离的桌面交互测试。桌面测试需要图形会话和 WebView2。已安装 Pandoc 时还会验证 EPUB、ODT 和 LaTeX。测试使用临时文稿和独立配置目录。
- 建议使用普通权限终端。若测试机以管理员权限运行，WebView2 会忽略通过环境变量指定的调试参数。此时请在测试前设置 `$env:STUDIO_ELEVATED_TESTS='1'`。交互测试使用单独编译的 `StudioIntegration.exe`，仍会直接验证两个发布程序的启动、文件打开和第二次启动时的文稿转交。免安装包和安装包均不包含这个测试程序。
- 先执行 `test:win` 或 `dist:win` 生成示例文件。`npm run test:word` 需要 .NET 8 SDK，用 Open XML SDK 校验生成的四份 Word 样稿。仅在安装 Word 的测试机上，可额外执行 `dotnet run --project windows/tests/word -c Release -- --word tests/results/windows/advanced.docx` 自动打开生成的样稿并渲染为 PDF。
- `npm run demo:win` 从真实测试样稿生成独立离线 HTML。`npm run test:demo` 在 Edge 中断网测试。设置 `STUDIO_BROWSER=chrome` 可换用 Chrome。
- `dist:win` 重新构建并执行 Windows 测试，再生成 `dist/版本号/windows` 下的两个程序、免安装 ZIP、当前用户安装包和 SHA-256 清单。测试用程序不会打包。
- `npm run verify:win` 可单独校验成品并启动解压后的两个程序。若已安装 7-Zip，可设置环境变量 `STUDIO_7Z` 指向 `7z.exe`，在不执行安装程序的情况下核对安装包内的文件。
- `dist:win` 还会另编译隔离测试安装器，在临时目录测试安装、文件占用、更新回滚和卸载，跳过真实注册表和快捷方式写入。正式发行前仍应在干净 Windows 虚拟机和实际目标 Office/WPS 版本上完成验收。
- 正式构建可设置 `STUDIO_REQUIRE_SIGNATURE=1`、`STUDIO_SIGN_CERT_SHA1`（当前用户个人证书库中的代码签名证书指纹）和 `STUDIO_SIGNTOOL`（Windows SDK signtool.exe 的绝对路径）。脚本对两个程序、卸载程序和安装包使用 SHA-256 签名与 RFC 3161 时间戳。默认使用 DigiCert 时间戳服务，可用 `STUDIO_TIMESTAMP_URL` 指定其他 HTTPS 服务。仅在已获授权的签名环境中配置。

## 许可

Copyright (c) 2026 Yukikazct。基于 MIT + No Capture License 1.1（`LicenseRef-MITNC-1.1`）。完整许可和第三方声明见随附的 `LICENSE.txt` 与 `THIRD_PARTY_NOTICES.txt`。安装版另附 NSIS 许可。
