Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID zlib
SetDatablockOptimize on

!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "WordFunc.nsh"
!include "Sections.nsh"

!define PRODUCT "Markdown Studio"
!define PROGRAM "Markdown Studio.exe"
!define NATIVE "Markdown Studio Native.exe"
!define PROGID "MarkdownStudio.Windows.Document"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MarkdownStudio.Windows"
!define START "$SMPROGRAMS\Markdown Studio"
!define OPEN "Software\Classes"
Name "${PRODUCT}"
!ifdef STUDIO_SETUP_TEST
OutFile "build\setup-test.exe"
SilentInstall silent
SilentUnInstall silent
!else
OutFile "${DIST}\Markdown-Studio-${VERSION}-win-x64-setup.exe"
!endif
!ifdef SIGN_UNINSTALL
!uninstfinalize '${SIGN_UNINSTALL}'
!endif
InstallDir "$LOCALAPPDATA\Programs\Markdown Studio"
Var staging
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

; The installer and uninstaller operate only on their known payload.
; Keep the previous version until the new one is completely staged.
!macro Payload OP
  !insertmacro ${OP} "${PROGRAM}"
  !insertmacro ${OP} "${NATIVE}"
  !insertmacro ${OP} "LICENSE.txt"
  !insertmacro ${OP} "THIRD_PARTY_NOTICES.txt"
  !insertmacro ${OP} "NSIS-LICENSE.txt"
  !insertmacro ${OP} "使用说明.md"
  !insertmacro ${OP} "Uninstall.exe"
!macroend

!macro CheckUnlocked FILE
  ${If} ${FileExists} "$INSTDIR\${FILE}"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${FILE}", i 0x40000000, i 0, p 0, i 3, i 128, p 0) p .r9'
    ${If} $9 == -1
      MessageBox MB_ICONSTOP "无法更新或移除 ${FILE}。请先保存文稿并关闭程序，确认安装目录可写后重试。" /SD IDOK
      SetErrorLevel 4
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r9)'
  ${EndIf}
!macroend

!macro Backup FILE
  ${If} ${FileExists} "$INSTDIR\${FILE}"
    ClearErrors
    Rename "$INSTDIR\${FILE}" "$staging\old-${FILE}"
    IfErrors restore
  ${EndIf}
!macroend

!macro InstallFile FILE
  ClearErrors
  Rename "$staging\${FILE}" "$INSTDIR\${FILE}"
  IfErrors rollback
!macroend

!macro UndoInstall FILE
  ${IfNot} ${FileExists} "$staging\${FILE}"
    Rename "$INSTDIR\${FILE}" "$staging\${FILE}"
  ${EndIf}
!macroend

!macro Restore FILE
  ${If} ${FileExists} "$staging\old-${FILE}"
    Rename "$staging\old-${FILE}" "$INSTDIR\${FILE}"
  ${EndIf}
!macroend

!macro Retire FILE
  Delete "$staging\old-${FILE}"
!macroend

!macro CleanStaging FILE
  Delete "$staging\${FILE}"
!macroend

!macro Sandbox
  ReadEnvStr $INSTDIR STUDIO_SETUP_TEST_DIR
  ${If} $INSTDIR == ""
  ${OrIfNot} ${FileExists} "$INSTDIR\studio-test-only"
    SetErrorLevel 9
    Abort
  ${EndIf}
!macroend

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
  !insertmacro Payload CheckUnlocked
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $staging "$INSTDIR"
  IfErrors unavailable
  Delete "$staging"
  CreateDirectory "$staging"
  IfErrors unavailable
  SetOutPath "$staging"
  IfErrors unavailable
  SetOverwrite on
  File "${DIST}\${PROGRAM}"
  File "${DIST}\${NATIVE}"
  File "${DIST}\LICENSE.txt"
  File "${DIST}\THIRD_PARTY_NOTICES.txt"
  File "${DIST}\使用说明.md"
  File "/oname=NSIS-LICENSE.txt" "build\deps\nsis-bundle\LICENSE"
  WriteUninstaller "$staging\Uninstall.exe"
  IfErrors failed
  SetOutPath "$INSTDIR"
  IfErrors failed
  !insertmacro Payload Backup
  !ifdef STUDIO_SETUP_TEST
    ; Simulate a failed write after replacing the first executable.
    ${If} ${FileExists} "$INSTDIR\simulate-interruption"
      !insertmacro InstallFile "${PROGRAM}"
      Goto rollback
    ${EndIf}
  !endif
  !insertmacro Payload InstallFile
  !insertmacro Payload Retire
  RMDir "$staging"
  !ifndef STUDIO_SETUP_TEST
  CreateDirectory "${START}"
  CreateShortCut "${START}\Markdown Studio.lnk" "$INSTDIR\${PROGRAM}"
  CreateShortCut "${START}\Markdown Studio Native.lnk" "$INSTDIR\${NATIVE}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${PRODUCT} (Windows x64)"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Yukikazct"
  WriteRegStr HKCU "${KEY}" "URLInfoAbout" "https://github.com/Yukikazct/Markdown-Studio/tree/windows-native"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" '"$INSTDIR\${PROGRAM}",0'
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE_KB}
  !endif
  Goto complete
rollback:
  !insertmacro Payload UndoInstall
restore:
  !insertmacro Payload Restore
failed:
  SetOutPath "$INSTDIR"
  !insertmacro Payload CleanStaging
  RMDir "$staging"
unavailable:
  MessageBox MB_ICONSTOP "安装未完成。请检查空间和目录权限后重试。若临时目录 $staging 仍在，请保留其中的旧版文件。" /SD IDOK
  SetErrorLevel 5
  Abort
complete:
SectionEnd

Section "添加到 Markdown 文件的“打开方式”" SEC_ASSOC
  !ifndef STUDIO_SETUP_TEST
  WriteRegDWORD HKCU "${KEY}" "OpenWith" 1
  WriteRegStr HKCU "${OPEN}\${PROGID}" "" "Markdown 文稿"
  WriteRegStr HKCU "${OPEN}\${PROGID}" "FriendlyAppName" "${PRODUCT}"
  WriteRegStr HKCU "${OPEN}\${PROGID}\DefaultIcon" "" '"$INSTDIR\${PROGRAM}",0'
  WriteRegStr HKCU "${OPEN}\${PROGID}\shell\open\command" "" '"$INSTDIR\${PROGRAM}" "%1"'
  !insertmacro Extensions OpenWith
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  !endif
SectionEnd

Section /o "创建桌面快捷方式" SEC_DESKTOP
  !ifndef STUDIO_SETUP_TEST
  CreateShortCut "$DESKTOP\Markdown Studio.lnk" "$INSTDIR\${PROGRAM}"
  WriteRegDWORD HKCU "${KEY}" "DesktopShortcut" 1
  !endif
SectionEnd

Section -Finish
  !ifndef STUDIO_SETUP_TEST
  ${IfNot} ${SectionIsSelected} ${SEC_ASSOC}
    ReadRegStr $0 HKCU "${OPEN}\${PROGID}\shell\open\command" ""
    ${If} $0 == '"$INSTDIR\${PROGRAM}" "%1"'
      !insertmacro Extensions RemoveOpenWith
      DeleteRegKey HKCU "${OPEN}\${PROGID}"
      System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    ${EndIf}
    WriteRegDWORD HKCU "${KEY}" "OpenWith" 0
  ${EndIf}
  ${IfNot} ${SectionIsSelected} ${SEC_DESKTOP}
    ReadRegDWORD $0 HKCU "${KEY}" "DesktopShortcut"
    ${If} $0 == 1
      Delete "$DESKTOP\Markdown Studio.lnk"
    ${EndIf}
    WriteRegDWORD HKCU "${KEY}" "DesktopShortcut" 0
  ${EndIf}
  !endif
SectionEnd

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "本版本需要 64 位 Windows 10 或更高版本。" /SD IDOK
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  !ifdef STUDIO_SETUP_TEST
    !insertmacro Sandbox
  !else
    ReadRegStr $0 HKCU "${KEY}" "DisplayVersion"
    ${If} $0 != ""
      ${VersionCompare} "$0" "${VERSION}" $1
      ${If} $1 == 1
        MessageBox MB_ICONSTOP "已安装更新的版本 $0。请使用新版安装程序。" /SD IDOK
        SetErrorLevel 6
        Abort
      ${EndIf}
      ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
      ${If} $1 != ""
        StrCpy $INSTDIR $1
      ${EndIf}
      ReadRegDWORD $1 HKCU "${KEY}" "DesktopShortcut"
      ${If} $1 == 1
        !insertmacro SelectSection ${SEC_DESKTOP}
      ${EndIf}
      ReadRegStr $1 HKCU "${OPEN}\${PROGID}\shell\open\command" ""
      ${If} $1 == ""
        !insertmacro UnselectSection ${SEC_ASSOC}
      ${EndIf}
    ${EndIf}
  !endif
FunctionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_PROGRAM} "提供完整版和轻量原生版两个入口。完整版使用 Microsoft Edge WebView2 运行时。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_ASSOC} "可通过右键菜单选择 Markdown Studio 打开文稿。原有默认应用保持不变。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_DESKTOP} "在当前用户的桌面上添加一个快捷方式。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !ifdef STUDIO_SETUP_TEST
    !insertmacro Sandbox
  !else
    ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
    ${If} $0 != "$INSTDIR"
      MessageBox MB_ICONSTOP "卸载程序与已安装的目录不匹配，请从系统设置中卸载。" /SD IDOK
      Abort
    ${EndIf}
  !endif
  !insertmacro Payload CheckUnlocked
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
  !ifndef STUDIO_SETUP_TEST
  Delete "${START}\Markdown Studio.lnk"
  Delete "${START}\Markdown Studio Native.lnk"
  RMDir "${START}"
  ReadRegDWORD $0 HKCU "${KEY}" "DesktopShortcut"
  ${If} $0 == 1
    Delete "$DESKTOP\Markdown Studio.lnk"
  ${EndIf}
  ReadRegStr $0 HKCU "${OPEN}\${PROGID}\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${PROGRAM}" "%1"'
    !insertmacro Extensions RemoveOpenWith
    DeleteRegKey HKCU "${OPEN}\${PROGID}"
  ${EndIf}
  DeleteRegKey HKCU "${KEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  !endif
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\NSIS-LICENSE.txt"
  Delete "$INSTDIR\使用说明.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
