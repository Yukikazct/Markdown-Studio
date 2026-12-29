#include "studio.h"
#include <richedit.h>

namespace studio {
namespace {
DWORD CALLBACK readRtf(DWORD_PTR cookie,BYTE* buffer,LONG amount,LONG* copied) {
    auto& input=*reinterpret_cast<std::string_view*>(cookie);
    *copied=static_cast<LONG>(std::min(input.size(),(size_t)amount));
    if (*copied) {
        std::memcpy(buffer,input.data(),*copied);
        input.remove_prefix(*copied);
    }
    return 0;
}
Reading format(const std::string& text,int fontSize,int width) {
    auto name=app->theme();
    bool dark=isDark(name);
    auto ink=dark?RGB(226,232,239):name=="paper"?RGB(67,62,53):RGB(32,39,47);
    auto accent=dark?RGB(145,203,249):name=="paper"?RGB(147,83,43):RGB(0,101,173);
    auto muted=dark?RGB(177,190,206):RGB(84,101,120);
    auto shade=dark?RGB(47,65,86):name=="paper"?RGB(237,232,221):RGB(232,241,249);
    return renderNative(wide(text),fontSize,ink,accent,muted,shade,width);
}
} // namespace
void PlainEditor::syncScroll(HWND origin) {
    auto t=tab.lock();
    if (syncing || !t || !t->active() || t->mode!="split" || !reader) return;
    auto target=origin==editor?reader:editor;
    auto range=[](HWND control) {
        SCROLLINFO info{sizeof(info),SIF_RANGE|SIF_PAGE|SIF_POS};
        GetScrollInfo(control,SB_VERT,&info);
        return std::pair{info.nPos,std::max(0,info.nMax-(int)info.nPage+1)};
    };
    auto [at,limit]=range(origin);
    auto [current,total]=range(target);
    if (limit<=0 || total<=0) return;
    POINT pt{};
    SendMessageW(target,EM_GETSCROLLPOS,0,(LPARAM)&pt);
    int next=MulDiv(at,total,limit);
    if (std::abs(next-current)<2) return;
    pt.y=next;
    syncing=true;
    SendMessageW(target,EM_SETSCROLLPOS,0,(LPARAM)&pt);
    syncing=false;
}
void PlainEditor::updatePreview() {
    auto t=tab.lock();
    if (!reader || !editor || !t || !t->active() || t->mode=="source") return;
    KillTimer(editor,PreviewTimer);
    try {
        auto rendering=format(text(),size,previewWidth);
        std::string_view input(rendering.rtf);
        EDITSTREAM stream{(DWORD_PTR)&input,0,readRtf};
        POINT pos{};
        SendMessageW(reader,EM_GETSCROLLPOS,0,(LPARAM)&pos);
        SendMessageW(reader,WM_SETREDRAW,FALSE,0);
        SendMessageW(reader,EM_STREAMIN,SF_RTF,(LPARAM)&stream);
        SendMessageW(reader,EM_SETSCROLLPOS,0,(LPARAM)&pos);
        SendMessageW(reader,EM_SETMODIFY,FALSE,0);
        SendMessageW(reader,WM_SETREDRAW,TRUE,0);
        InvalidateRect(reader,nullptr,TRUE);
        if (stream.dwError) throw Error("Windows 阅读控件无法显示这份文稿，已保留源码。");
        chapters=std::move(rendering.chapters);
        stale=false;
        syncScroll(editor);
    } catch (...) {
        t->mode="source";
        position();
        if (auto frame=t->parent.lock()) frame->refresh();
        focus();
        throw;
    }
}
void PlainEditor::showMode(std::string mode) {
    auto t=tab.lock();
    if (!t || (mode!="source" && mode!="preview" && mode!="split")) return;
    if (mode==t->mode) return;
    if (findWindow && IsWindow(findWindow)) DestroyWindow(findWindow);
    findWindow=nullptr;
    t->mode=mode;
    stale=true;
    if (auto frame=t->parent.lock()) {
        position();
        frame->refresh();
        InvalidateRect(frame->hwnd,nullptr,FALSE);
    }
    focus();
}
void PlainEditor::headingMenu() {
    auto t=tab.lock();
    if (!t) return;
    if (stale) chapters=format(text(),size,previewWidth).chapters;
    if (chapters.empty()) {t->notice("这篇文稿还没有标题。");return;}
    HMENU menu=CreatePopupMenu();
    Finally destroy{[&]{DestroyMenu(menu);}};
    HMENU page=menu;
    constexpr size_t batch=32;
    for (size_t i=0;i<chapters.size() && i<60000;++i) {
        const auto& chapter=chapters[i];
        if (chapters.size()>batch && i%batch==0) {
            page=CreatePopupMenu();
            auto label=std::to_wstring(i+1)+L" – "+std::to_wstring(std::min(i+batch,chapters.size()))+
                       L"   "+chapter.title.substr(0,22);
            AppendMenuW(menu,MF_POPUP,(UINT_PTR)page,label.c_str());
        }
        std::wstring name((chapter.level-1)*2,L' ');
        for (auto c:chapter.title) {if (c=='&') name+='&';name+=c;}
        AppendMenuW(page,MF_STRING,i+1,name.c_str());
    }
    auto frame=t->parent.lock();
    POINT pt{frame->units(44),frame->barHeight()};ClientToScreen(t->owner(),&pt);
    auto chosen=TrackPopupMenu(menu,TPM_RETURNCMD|TPM_NONOTIFY,pt.x,pt.y,0,t->owner(),nullptr);
    if (!chosen || chosen>(int)chapters.size()) return;
    const auto& h=chapters[chosen-1];
    if (t->mode!="preview") {
        auto line=SendMessageW(editor,EM_EXLINEFROMCHAR,0,h.source);
        auto start=SendMessageW(editor,EM_LINEINDEX,line,0);
        SendMessageW(editor,EM_SETSEL,start,start);
        SendMessageW(editor,EM_LINESCROLL,0,line-SendMessageW(editor,EM_GETFIRSTVISIBLELINE,0,0));
    }
    if (t->mode!="source") {
        FINDTEXTEXW findTitle{{0,-1},const_cast<wchar_t*>(h.title.c_str()),{}};
        for (int i=0;i<chosen;++i) if (chapters[i].title==h.title) {
            if (SendMessageW(reader,EM_FINDTEXTEXW,FR_DOWN|FR_MATCHCASE,(LPARAM)&findTitle)<0) break;
            findTitle.chrg.cpMin=findTitle.chrgText.cpMax;
        }
        if (findTitle.chrgText.cpMin>=0) {
            auto line=SendMessageW(reader,EM_EXLINEFROMCHAR,0,findTitle.chrgText.cpMin);
            SendMessageW(reader,EM_LINESCROLL,0,line-SendMessageW(reader,EM_GETFIRSTVISIBLELINE,0,0));
        }
    }
    status();
    focus();
}
} // namespace studio
