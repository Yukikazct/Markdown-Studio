#include "studio.h"
#include <shellapi.h>

namespace studio {
namespace {
std::string titleFromHeading(std::string_view text) {
    for (size_t pos=0;pos<text.size();) {
        auto end=text.find('\n',pos);
        auto line=text.substr(pos,end-pos);
        auto n=line.find_first_not_of('#');
        if (n>=1 && n<=6 && n<line.size() && (line[n]==' ' || line[n]=='\t')) return safeFilename(line.substr(n+1));
        if (end==text.npos) break;
        pos=end+1;
    }
    return "未命名";
}
void clipboard(HWND owner) {
    for (int i=0;i<8;++i) {
        if (OpenClipboard(owner)) return;
        Sleep(8);
    }
    fail("剪贴板正忙");
}
} // namespace

Path suggestedName(const Document& doc, const Path& root, const std::string& text, bool asUtf8) {
    if (!doc.file.empty() && !asUtf8) return doc.file;
    auto dir=!doc.file.empty()?doc.file.parent_path():!root.empty()?root:knownFolder(FOLDERID_Documents);
    std::wstring name=doc.file.empty()?wide(titleFromHeading(text)):doc.file.stem().wstring();
    return dir/(name+(asUtf8?L"-UTF8.md":L".md"));
}
void setClipboard(HWND owner, const std::string& text) {
    auto unicode=wide(text);
    const auto count=(unicode.size()+1)*sizeof(wchar_t);
    HGLOBAL memory=GlobalAlloc(GMEM_MOVEABLE,count);
    if (!memory) fail("无法准备剪贴板");
    Finally release{[&]{if (memory) GlobalFree(memory);}};
    auto buffer=GlobalLock(memory);
    if (!buffer) fail("无法准备剪贴板");
    std::memcpy(buffer,unicode.c_str(),count); GlobalUnlock(memory);
    clipboard(owner);
    Finally close{[]{ CloseClipboard(); }};
    if (!EmptyClipboard() || !SetClipboardData(CF_UNICODETEXT,memory)) fail("无法写入剪贴板");
    memory=nullptr;
}
std::string getClipboard(HWND owner) {
    clipboard(owner);
    Finally close{[]{ CloseClipboard(); }};
    auto handle=GetClipboardData(CF_UNICODETEXT);
    if (!handle) return {};
    auto buffer=(wchar_t*)GlobalLock(handle);
    if (!buffer) return {};
    Finally unlock{[&]{GlobalUnlock(handle);}};
    std::wstring value(buffer,wcsnlen_s(buffer,GlobalSize(handle)/sizeof(wchar_t)));
    return decode(utf8(value),"utf8").body;
}
void showInFolder(const Path& file) {
    if (file.empty() || !fs::exists(file)) throw Error("请先保存文稿。");
    PIDLIST_ABSOLUTE pidl=nullptr;
    check(SHParseDisplayName(file.c_str(),nullptr,&pidl,0,nullptr));
    Finally free{[&]{CoTaskMemFree(pidl);}};
    check(SHOpenFolderAndSelectItems(pidl,0,nullptr,0),"无法在文件资源管理器中显示");
}
void recycle(HWND owner, const Path& file) {
    ComPtr<IFileOperation> op;
    check(CoCreateInstance(CLSID_FileOperation,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&op)));
    check(op->SetOwnerWindow(owner));
    check(op->SetOperationFlags(FOFX_RECYCLEONDELETE|FOF_ALLOWUNDO|FOF_WANTNUKEWARNING));
    ComPtr<IShellItem> item;
    check(SHCreateItemFromParsingName(file.c_str(),nullptr,IID_PPV_ARGS(&item)));
    check(op->DeleteItem(item.Get(),nullptr));
    check(op->PerformOperations(),"无法移到回收站");
    BOOL canceled=FALSE;
    check(op->GetAnyOperationsAborted(&canceled));
    if (canceled) throw Error("已取消。");
}
void openUrl(HWND owner, std::string_view url) {
    auto value=wide(url);
    auto prefix=lower(value.substr(0,8));
    if (!(prefix.starts_with(L"https://") || prefix.starts_with(L"http://") || prefix.starts_with(L"mailto:")) ||
        value.find_first_of(L"\r\n\"")!=value.npos || value.find(L'\0')!=value.npos)
        throw Error("不支持此链接。");
    if ((INT_PTR)ShellExecuteW(owner,L"open",value.c_str(),nullptr,nullptr,SW_SHOWNORMAL)<=32) fail("无法打开外部链接");
}
void showAbout(HWND owner) {
    auto answer=ask(owner,"Markdown Studio  "+std::string(STUDIO_VERSION),
        "Windows x64  ·  本地 Markdown 写作与阅读\n\n© 2026 Yukikazct\nMIT + No Capture License 1.1",
        {L"确定",L"项目许可",L"第三方声明",L"项目主页"});
    if (answer==3) { openUrl(owner,"https://github.com/Yukikazct/Markdown-Studio/tree/windows-native"); return; }
    if (answer==1 || answer==2) {
        auto doc=Document::untitled(std::string(resource(answer==1?ResourceLicense:ResourceNotices)),
                                    answer==1?"项目许可":"第三方声明");
        auto frame=app->newWindow(true);
        frame->add(std::move(doc));
        frame->show();
    }
}
} // namespace studio
