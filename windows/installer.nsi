Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID zlib
SetDatablockOptimize on

!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"

!define PRODUCT "Markdown Studio"
!define PROGRAM "Markdown Studio.exe"
!define NATIVE "Markdown Studio Native.exe"
!define PROGID "MarkdownStudio.Windows.Document"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MarkdownStudio.Windows"
!define START "$SMPROGRAMS\Markdown Studio"
!define OPEN "Software\Classes"
Name "${PRODUCT}"
OutFile "${DIST}\Markdown-Studio-${VERSION}-win-x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Markdown Studio"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${PRODUCT}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "FileDescription" "Markdown Studio Windows 安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Copyright (c) 2026 Yukikazct · MITNC-1.1"

!define MUI_ICON "build\studio.ico"
!define MUI_UNICON "build\studio.ico"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_TEXT_TOP "仅为当前用户安装到 $INSTDIR。更新前请先保存文稿并关闭所有 Markdown Studio 窗口。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PROGRAM}"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Markdown Studio"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将卸载 Markdown Studio。请先保存文稿并关闭应用。个人文稿、偏好设置、恢复草稿和历史版本将保留。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "本版本需要 64 位 Windows 10 或更高版本。" /SD IDOK
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
FunctionEnd

!macro OpenWith EXT
  WriteRegStr HKCU "${OPEN}\.${EXT}\OpenWithProgids" "${PROGID}" ""
!macroend

!macro RemoveOpenWith EXT
  DeleteRegValue HKCU "${OPEN}\.${EXT}\OpenWithProgids" "${PROGID}"
  DeleteRegKey /ifempty HKCU "${OPEN}\.${EXT}\OpenWithProgids"
  DeleteRegKey /ifempty HKCU "${OPEN}\.${EXT}"
!macroend

!macro Extensions COMMAND
  !insertmacro ${COMMAND} md
  !insertmacro ${COMMAND} markdown
  !insertmacro ${COMMAND} mdown
  !insertmacro ${COMMAND} mkdn
  !insertmacro ${COMMAND} mkd
  !insertmacro ${COMMAND} mdx
  !insertmacro ${COMMAND} qmd
!macroend

Section "Markdown Studio 和开始菜单快捷方式" SEC_PROGRAM
  SectionIn RO
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${DIST}\${PROGRAM}"
  File "${DIST}\${NATIVE}"
  File "${DIST}\LICENSE.txt"
  File "${DIST}\THIRD_PARTY_NOTICES.txt"
  File "${DIST}\使用说明.md"
  File "/oname=NSIS-LICENSE.txt" "build\deps\nsis-bundle\LICENSE"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "${START}"
  CreateShortCut "${START}\Markdown Studio.lnk" "$INSTDIR\${PROGRAM}"
  CreateShortCut "${START}\Markdown Studio Native.lnk" "$INSTDIR\${NATIVE}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${PRODUCT} (Windows x64)"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" '"$INSTDIR\${PROGRAM}",0'
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE_KB}
SectionEnd

Section "添加到 Markdown 文件的“打开方式”" SEC_ASSOC
  WriteRegStr HKCU "${OPEN}\${PROGID}" "" "Markdown 文稿"
  WriteRegStr HKCU "${OPEN}\${PROGID}" "FriendlyAppName" "${PRODUCT}"
  WriteRegStr HKCU "${OPEN}\${PROGID}\DefaultIcon" "" '"$INSTDIR\${PROGRAM}",0'
  WriteRegStr HKCU "${OPEN}\${PROGID}\shell\open\command" "" '"$INSTDIR\${PROGRAM}" "%1"'
  !insertmacro Extensions OpenWith
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section /o "创建桌面快捷方式" SEC_DESKTOP
  CreateShortCut "$DESKTOP\Markdown Studio.lnk" "$INSTDIR\${PROGRAM}"
  WriteRegDWORD HKCU "${KEY}" "DesktopShortcut" 1
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_PROGRAM} "提供完整版和轻量原生版两个入口。完整版使用 Microsoft Edge WebView2 运行时。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_ASSOC} "可通过右键菜单选择 Markdown Studio 打开文稿。原有默认应用保持不变。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_DESKTOP} "在当前用户的桌面上添加一个快捷方式。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  ; Remove only the installed program and shortcuts. Never touch the user profile.
  ClearErrors
  Delete "$INSTDIR\${NATIVE}"
  IfErrors 0 +3
    MessageBox MB_ICONSTOP "请先关闭 Markdown Studio Native 窗口后重试。" /SD IDOK
    Abort
  Delete "$INSTDIR\${PROGRAM}"
  IfErrors 0 +3
    MessageBox MB_ICONSTOP "无法移除应用，请关闭所有 Markdown Studio 窗口后重试。" /SD IDOK
    Abort
  Delete "${START}\Markdown Studio.lnk"
  Delete "${START}\Markdown Studio Native.lnk"
  RMDir "${START}"
  ReadRegDWORD $0 HKCU "${KEY}" "DesktopShortcut"
  ${If} $0 == 1
    Delete "$DESKTOP\Markdown Studio.lnk"
  ${EndIf}
  !insertmacro Extensions RemoveOpenWith
  DeleteRegKey HKCU "${OPEN}\${PROGID}"
  DeleteRegKey HKCU "${KEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\NSIS-LICENSE.txt"
  Delete "$INSTDIR\使用说明.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
