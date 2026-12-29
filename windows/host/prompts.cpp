#include "studio.h"

namespace studio {
namespace {
constexpr COMDLG_FILTERSPEC documentFilters[]={
    {L"Markdown 和文本", L"*.md;*.markdown;*.mdown;*.mkdn;*.mkd;*.txt;*.mdx;*.qmd"},
    {L"所有文件",L"*.*"}
};
constexpr COMDLG_FILTERSPEC pictureFilters[]={
    {L"图像",L"*.png;*.jpg;*.jpeg;*.gif;*.webp;*.svg;*.avif;*.bmp;*.apng;*.tif;*.tiff;*.ico"}
};
Path itemPath(IShellItem* item) {
    ComString path;
    check(item->GetDisplayName(SIGDN_FILESYSPATH,&path.value),"无法获取文件路径");
    return path.str();
}
} // namespace

void alert(HWND owner, const std::string& text) {
    MessageBoxW(owner,wide(text).c_str(),AppName,MB_OK|MB_ICONWARNING);
}
int ask(HWND owner, const std::string& title, const std::string& detail,
        const std::vector<std::wstring>& buttons, int defaultIndex, int cancelIndex) {
    auto main=wide(title), message=wide(detail);
    TASKDIALOGCONFIG config{};
    config.cbSize=sizeof(config);
    config.hwndParent=owner;
    config.dwFlags=TDF_ALLOW_DIALOG_CANCELLATION|TDF_POSITION_RELATIVE_TO_WINDOW|TDF_SIZE_TO_CONTENT;
    config.pszWindowTitle=AppName;
    config.pszMainInstruction=main.c_str();
    config.pszContent=message.c_str();
    config.pszMainIcon=TD_INFORMATION_ICON;
    std::vector<TASKDIALOG_BUTTON> ids;
    for (int i=0;i<(int)buttons.size();++i) ids.push_back({100+i,buttons[i].c_str()});
    config.cButtons=(UINT)ids.size(); config.pButtons=ids.data();
    config.nDefaultButton=100+defaultIndex;
    int choice=0;
    check(TaskDialogIndirect(&config,&choice,nullptr,nullptr),"无法显示确认对话框");
    return choice>=100 ? choice-100 : cancelIndex;
}
std::vector<Path> pickFiles(HWND owner, bool folder, bool images) {
    ComPtr<IFileOpenDialog> dlg;
    check(CoCreateInstance(CLSID_FileOpenDialog,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&dlg)));
    DWORD options=0;
    dlg->GetOptions(&options);
    options|=FOS_FORCEFILESYSTEM|FOS_FILEMUSTEXIST|FOS_PATHMUSTEXIST|FOS_NOCHANGEDIR|FOS_DONTADDTORECENT;
    if (folder) options|=FOS_PICKFOLDERS;
    else if (!images) options|=FOS_ALLOWMULTISELECT;
    dlg->SetOptions(options);
    dlg->SetTitle(folder?L"打开文件夹":images?L"插入图像":L"打开 Markdown 文稿");
    if (!folder) dlg->SetFileTypes(images?1:2,images?pictureFilters:documentFilters);
    auto result=dlg->Show(owner);
    if (result==HRESULT_FROM_WIN32(ERROR_CANCELLED)) return {};
    check(result,"无法打开选择窗口");
    ComPtr<IShellItemArray> files;
    check(dlg->GetResults(&files));
    DWORD count=0; files->GetCount(&count);
    std::vector<Path> paths;
    for (DWORD n=0;n<count;++n) {
        ComPtr<IShellItem> file;
        check(files->GetItemAt(n,&file));
        paths.push_back(itemPath(file.Get()));
    }
    return paths;
}
Path chooseSave(HWND owner, const Path& suggested, const std::string& type) {
    const bool doc=type=="md";
    ComPtr<IFileSaveDialog> dlg;
    check(CoCreateInstance(CLSID_FileSaveDialog,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&dlg)));
    DWORD options=0; dlg->GetOptions(&options);
    dlg->SetOptions(options|FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_OVERWRITEPROMPT|FOS_NOCHANGEDIR|FOS_DONTADDTORECENT);
    auto extension=wide(type);
    auto label=doc?L"Markdown 文稿"s:wide(exportTitle(type));
    auto suffix=L"*."+extension;
    COMDLG_FILTERSPEC filters[]={{label.c_str(),suffix.c_str()},{L"所有文件",L"*.*"}};
    dlg->SetFileTypes(2,doc?documentFilters:filters);
    dlg->SetTitle(doc?L"保存 Markdown 文稿":(L"导出 "+label).c_str());
    dlg->SetDefaultExtension(extension.c_str());
    dlg->SetFileName(suggested.filename().c_str());
    ComPtr<IShellItem> parent;
    if (SUCCEEDED(SHCreateItemFromParsingName(suggested.parent_path().c_str(),nullptr,IID_PPV_ARGS(&parent))))
        dlg->SetFolder(parent.Get());
    auto result=dlg->Show(owner);
    if (result==HRESULT_FROM_WIN32(ERROR_CANCELLED)) return {};
    check(result,"无法显示保存窗口");
    ComPtr<IShellItem> file;
    check(dlg->GetResult(&file));
    return itemPath(file.Get());
}
} // namespace studio
