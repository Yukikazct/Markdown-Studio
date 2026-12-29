#include "studio.h"
#include <windowsx.h>
#include <dwmapi.h>
#include <shellapi.h>

namespace studio {
namespace {
int frameWidth(UINT dpi) {
    return GetSystemMetricsForDpi(SM_CXSIZEFRAME,dpi)+GetSystemMetricsForDpi(SM_CXPADDEDBORDER,dpi);
}
POINT mousePoint(LPARAM l) { return {GET_X_LPARAM(l),GET_Y_LPARAM(l)}; }
} // namespace
void Frame::create() {
    auto monitor=MonitorFromWindow(GetForegroundWindow(),MONITOR_DEFAULTTOPRIMARY);
    MONITORINFO info{sizeof(info)};
    GetMonitorInfoW(monitor,&info);
    const auto bounds=info.rcWork;
    dpi=(int)GetDpiForSystem();
    int width=std::min<int>(units(1192),bounds.right-bounds.left);
    int height=std::min<int>(units(864),bounds.bottom-bounds.top);
    int x=(bounds.left+bounds.right-width)/2;
    int y=(bounds.top+bounds.bottom-height)/2;
    auto& saved=app->store.placement;
    if (saved.is_object() && app->windows.empty()) {
        RECT r{saved.value("x",x),saved.value("y",y)};
        r.right=r.left+saved.value("width",width);
        r.bottom=r.top+saved.value("height",height);
        if (MonitorFromRect(&r,MONITOR_DEFAULTTONULL) && r.right-r.left>=640 && r.bottom-r.top>=400) {
            x=r.left; y=r.top; width=r.right-x; height=r.bottom-y;
        }
    } else if (!app->windows.empty()) {
        RECT r{}; GetWindowRect(app->windows.back()->hwnd,&r);
        x=std::min<int>(bounds.right-width,r.left+units(28));
        y=std::min<int>(bounds.bottom-height,r.top+units(28));
    }
    if (!CreateWindowExW(WS_EX_APPWINDOW,FrameClass,AppName,WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
        x,y,width,height,nullptr,nullptr,GetModuleHandleW(nullptr),this)) fail("无法创建文稿窗口");
    dpi=(int)GetDpiForWindow(hwnd);
    DragAcceptFiles(hwnd,TRUE);
    tooltip=CreateWindowExW(WS_EX_TOPMOST,TOOLTIPS_CLASSW,nullptr,WS_POPUP|TTS_ALWAYSTIP|TTS_NOPREFIX,
                             CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,hwnd,nullptr,GetModuleHandleW(nullptr),nullptr);
    TOOLINFOW tool{sizeof(tool)};
    tool.hwnd=hwnd; tool.uFlags=TTF_SUBCLASS|TTF_IDISHWND; tool.uId=(UINT_PTR)hwnd; tool.lpszText=LPSTR_TEXTCALLBACKW;
    SendMessageW(tooltip,TTM_ADDTOOLW,0,(LPARAM)&tool);
    SendMessageW(tooltip,TTM_SETDELAYTIME,TTDT_INITIAL,450);
    SendMessageW(tooltip,TTM_SETMAXTIPWIDTH,0,units(460));
    themeChanged();
    SetWindowPos(hwnd,nullptr,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED|SWP_NOACTIVATE);
}
void Frame::show() {
    if (!hwnd || app->hidden) return;
    if (IsIconic(hwnd)) ShowWindow(hwnd,SW_RESTORE);
    else if (!IsWindowVisible(hwnd)) {
        auto& saved=app->store.placement;
        bool zoom=app->windows.size()==1 && saved.is_object() && saved.value("maximized",false);
        ShowWindow(hwnd,zoom?SW_SHOWMAXIMIZED:SW_SHOWNORMAL);
    }
    SetForegroundWindow(hwnd);
    if (active) active->focus();
}
void Frame::rememberBounds() {
    if (fullscreen || app->windows.size()>1 || !hwnd) return;
    WINDOWPLACEMENT pos{sizeof(pos)};
    if (!GetWindowPlacement(hwnd,&pos)) return;
    auto r=pos.rcNormalPosition;
    app->store.placement={{"x",r.left},{"y",r.top},{"width",r.right-r.left},{"height",r.bottom-r.top},
                          {"maximized",IsZoomed(hwnd)!=FALSE}};
    try {app->store.write();} catch (...) {}
}
void Frame::themeChanged() {
    BOOL dark=isDark(app->theme());
    DwmSetWindowAttribute(hwnd,DWMWA_USE_IMMERSIVE_DARK_MODE,&dark,sizeof(dark));
    for (auto& t:tabs) if (t->plain) t->plain->theme();
    InvalidateRect(hwnd,nullptr,FALSE);
}
void Frame::refresh() {
    if (!hwnd) return;
    std::wstring title=active?(active->doc.dirty?L"* "s:L""s)+wide(active->doc.name())+L" — ":L"";
    title+=AppName;
    if (active && active->plain) title+=L" Native";
    SetWindowTextW(hwnd,title.c_str());
    layout();
    RECT r{};GetClientRect(hwnd,&r);r.bottom=barHeight();
    InvalidateRect(hwnd,&r,FALSE);
}
TabPtr Frame::add(Document doc, Path root, bool welcome, int line, std::string anchor) {
    if (closing) throw Error("窗口正在关闭。");
    auto t=std::make_shared<Tab>();
    t->parent=weak_from_this();
    t->doc=std::move(doc); t->root=std::move(root); t->welcome=welcome;
    t->startLine=line; t->anchor=std::move(anchor);
    auto previous=active;
    tabs.push_back(t);
    try {
        select(t,false);
        t->initialize();
    } catch (...) {
        t->dispose();
        std::erase(tabs,t);
        active.reset();
        if (previous && !previous->dead) select(previous,false);
        else refresh();
        throw;
    }
    refresh();
    return t;
}
void Frame::select(TabPtr tab, bool bring) {
    if (!tab || tab->dead || !hwnd) return;
    auto old=active;
    active=tab;
    if (old && old!=active) old->position();
    active->position();
    refresh();
    if (bring) show();
    else active->focus();
    if (tab->ready && old!=active) tab->send("activated");
}
void Frame::forget(const TabPtr& tab) {
    if (!tab->doc.file.empty() && app->store.prefs.value("rememberRecent",true)) {
        app->closed.push_front(tab->doc.file);
        if (app->closed.size()>20) app->closed.pop_back();
    }
    app->store.discard(tab->doc);
    tab->dispose();
}
void Frame::close(TabPtr only) {
    if (closing || !hwnd) return;
    if (only && only->dead) return;
    auto pending=std::make_shared<std::deque<TabPtr>>();
    for (auto& t:tabs) {
        if (only && t!=only) continue;
        if (t->busy || t->exporting) {t->notice("请等待正在进行的保存或导出完成。");return;}
        pending->push_back(t);
    }
    if (pending->empty() && only) return;
    closing=true;
    // Freeze this frame while gathering snapshots. A canceled close preserves
    // every tab and its recovery file, including earlier 'discard' decisions.
    EnableWindow(hwnd,FALSE);
    confirm(pending,only);
}
void Frame::confirm(std::shared_ptr<std::deque<TabPtr>> pending, TabPtr only) {
    if (pending->empty()) {
        if (!only || tabs.size()==1) {
            rememberBounds();
            for (auto& tab:tabs) forget(tab);
            tabs.clear(); active.reset();
            DestroyWindow(hwnd);
            return;
        }
        size_t index=std::find(tabs.begin(),tabs.end(),only)-tabs.begin();
        forget(only);
        std::erase(tabs,only);
        closing=false;
        EnableWindow(hwnd,TRUE);
        select(active==only?tabs[std::min(index,tabs.size()-1)]:active);
        return;
    }
    auto tab=pending->front(); pending->pop_front();
    tab->snapshot([self=shared_from_this(),tab,pending,only](Json data){
        try {
            if (tab->confirmSave(data)) {self->confirm(pending,only);return;}
        } catch (const std::exception& e) {alert(self->hwnd,reason(e));}
        self->closing=false;
        EnableWindow(self->hwnd,TRUE);
        self->select(tab);
    });
}
void Frame::toggleFullscreen() {
    if (!fullscreen) {
        GetWindowPlacement(hwnd,&placement);
        style=(DWORD)GetWindowLongPtrW(hwnd,GWL_STYLE);
        MONITORINFO info{sizeof(info)};
        GetMonitorInfoW(MonitorFromWindow(hwnd,MONITOR_DEFAULTTONEAREST),&info);
        auto r=info.rcMonitor;
        fullscreen=true;
        SetWindowLongPtrW(hwnd,GWL_STYLE,style&~WS_OVERLAPPEDWINDOW);
        SetWindowPos(hwnd,HWND_TOP,r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_FRAMECHANGED);
    } else {
        fullscreen=false;
        SetWindowLongPtrW(hwnd,GWL_STYLE,style);
        SetWindowPlacement(hwnd,&placement);
        SetWindowPos(hwnd,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER);
    }
    refresh();resizeViews();
    if (active) active->focus();
}
RECT Frame::area() const {
    RECT r{}; GetClientRect(hwnd,&r);
    r.top=std::min<int>(r.bottom,barHeight());
    return r;
}
void Frame::resizeViews() {
    if (active) active->position();
}
void Frame::drop(const std::vector<Path>& paths) {
    if (!active || closing) return;
    auto target=active;
    auto key=target->doc.key;
    auto items=target->drop(paths);
    if (!items.empty()) target->send("insertImages",Json{{"id",key},{"items",std::move(items)}});
}
LRESULT Frame::process(UINT msg, WPARAM w, LPARAM l) {
    if (msg==findMessage && findMessage) {searchEvent(l);return 0;}
    switch (msg) {
    case WM_NCCALCSIZE:
        if (w && !fullscreen) {
            auto rect=&((NCCALCSIZE_PARAMS*)l)->rgrc[0];
            auto top=rect->top;
            DefWindowProcW(hwnd,msg,w,l);
            rect->top=top+(IsZoomed(hwnd)?frameWidth(dpi):0);
            return 0;
        }
        if (fullscreen) return 0;
        break;
    case WM_NCHITTEST: {
        auto result=DefWindowProcW(hwnd,msg,w,l);
        if (result!=HTCLIENT || fullscreen) return result;
        auto pt=mousePoint(l); ScreenToClient(hwnd,&pt);
        RECT r{};GetClientRect(hwnd,&r);
        if (!IsZoomed(hwnd) && pt.y<units(5))
            return pt.x<frameWidth(dpi)?HTTOPLEFT:pt.x>r.right-frameWidth(dpi)?HTTOPRIGHT:HTTOP;
        int i=hit(pt);
        if (i>=0) {
            if (hits[i].action=="maximize") return HTMAXBUTTON;
            if (hits[i].action=="appIcon") return HTSYSMENU;
            return HTCLIENT;
        }
        return pt.y<units(42)?HTCAPTION:HTCLIENT;
    }
    case WM_NCMOUSEMOVE:
        if (w==HTMAXBUTTON) {
            auto pt=mousePoint(l);ScreenToClient(hwnd,&pt);track(hit(pt));
            TRACKMOUSEEVENT event{sizeof(event),TME_LEAVE|TME_NONCLIENT,hwnd,0};TrackMouseEvent(&event);
        } else track(-1);
        break;
    case WM_NCMOUSELEAVE:track(-1);break;
    case WM_NCLBUTTONDOWN:
        if (w==HTMAXBUTTON) {
            auto pt=mousePoint(l); ScreenToClient(hwnd,&pt);
            pressed=hit(pt); SetCapture(hwnd);return 0;
        }
        break;
    case WM_NCACTIVATE: return DefWindowProcW(hwnd,msg,w,-1);
    case WM_GETMINMAXINFO: {
        auto info=(MINMAXINFO*)l;
        info->ptMinTrackSize={units(650),units(425)};
        return 0;
    }
    case WM_DPICHANGED: {
        dpi=HIWORD(w);
        auto r=(RECT*)l;
        SetWindowPos(hwnd,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        for (auto& tab:tabs) if (tab->plain) tab->plain->theme();
        layout(); resizeViews(); InvalidateRect(hwnd,nullptr,FALSE);
        return 0;
    }
    case WM_MOVE:
        if (active && active->controller) active->controller->NotifyParentWindowPositionChanged();
        break;
    case WM_SIZE:
        layout(); resizeViews(); InvalidateRect(hwnd,nullptr,FALSE); return 0;
    case WM_PAINT:paint();return 0;
    case WM_ERASEBKGND:return 1;
    case WM_MOUSEMOVE: {
        int index=hit(mousePoint(l));track(index);
        if (!tracking) { TRACKMOUSEEVENT event{sizeof(event),TME_LEAVE,hwnd,0};TrackMouseEvent(&event);tracking=true; }
        return 0;
    }
    case WM_MOUSELEAVE: tracking=false;track(-1);return 0;
    case WM_LBUTTONDOWN:
        pressed=hit(mousePoint(l));if(pressed>=0) SetCapture(hwnd); return 0;
    case WM_LBUTTONUP: {
        int old=pressed;pressed=-1;
        if (GetCapture()==hwnd) ReleaseCapture();
        if (old>=0 && old==hit(mousePoint(l)) && old<(int)hits.size()) {auto item=hits[old];click(item);}
        return 0;
    }
    case WM_CAPTURECHANGED:pressed=-1;break;
    case WM_MBUTTONUP:case WM_RBUTTONUP: {
        auto pt=mousePoint(l);
        int i=hit(pt);
        if (i>=0 && (hits[i].action=="tab" || hits[i].action=="closeTab")) {
            auto index=hits[i].index;
            if (msg==WM_MBUTTONUP) close(tabs.at(index));
            else {ClientToScreen(hwnd,&pt);popup("tab",pt,index);}
        }
        return 0;
    }
    case WM_NOTIFY: {
        auto header=(NMHDR*)l;
        if (header->hwndFrom==tooltip && header->code==TTN_GETDISPINFOW) {
            auto data=(NMTTDISPINFOW*)l;
            data->lpszText=tip.data();return 0;
        }
        break;
    }
    case WM_SYSCOMMAND:
        if ((w&0xfff0)==SC_KEYMENU && !l) {invoke({"menu","file"});return 0;}
        break;
    case WM_KEYDOWN:case WM_SYSKEYDOWN:
        if (shortcut((UINT)w,GetKeyState(VK_CONTROL)<0,GetKeyState(VK_SHIFT)<0,GetKeyState(VK_MENU)<0)) return 0;
        break;
    case WM_ACTIVATE:
        appActive=LOWORD(w)!=WA_INACTIVE;
        if (appActive) {
            app->last=weak_from_this();
            if (active && active->ready && !closing && !active->busy) active->send("activated");
        }
        InvalidateRect(hwnd,nullptr,FALSE);
        break;
    case WM_SETFOCUS:if (active && !closing) active->focus();return 0;
    case WM_SETTINGCHANGE:case WM_THEMECHANGED:app->updateTheme();break;
    case WM_DROPFILES: {
        HDROP handle=(HDROP)w;
        Finally finish{[&]{DragFinish(handle);}};
        UINT count=DragQueryFileW(handle,0xffffffff,nullptr,0);
        std::vector<Path> files;
        for (UINT n=0;n<count;++n) {
            std::wstring file(DragQueryFileW(handle,n,nullptr,0)+1,L'\0');
            file.resize(DragQueryFileW(handle,n,file.data(),(UINT)file.size()));
            files.emplace_back(file);
        }
        drop(files);return 0;
    }
    case WM_COMMAND:
        if (active && active->plain && (HWND)l==active->plain->editor && HIWORD(w)==EN_CHANGE) active->plain->changed();
        return 0;
    case WM_TIMER:
        if (w==ExportTimer) {
            bool more=false;
            for (auto& t:tabs) if (t->exporting) {t->checkExport();more=true;}
            if (!more) KillTimer(hwnd,ExportTimer);
            return 0;
        }
        if (w==LoadTimer) {
            bool more=false;
            auto tick=GetTickCount64();
            for (auto& t:tabs) if (!t->ready && t->loadDeadline) {
                if (tick<t->loadDeadline) {more=true;continue;}
                t->loadDeadline=0;
                post([weak=t->weak_from_this()] {
                    if (auto tab=weak.lock(); tab && !tab->ready)
                        tab->fallback("排版编辑器启动超时，已切换到 Windows 原生编辑器。");
                });
            }
            if (!more) KillTimer(hwnd,LoadTimer);
            return 0;
        }
        break;
    case WM_QUERYENDSESSION:
        for (auto& t:tabs) if (t->doc.dirty || t->busy) {post([weak=weak_from_this()]{if(auto f=weak.lock()) f->close();});return FALSE;}
        return TRUE;
    case WM_CLOSE:close();return 0;
    case WM_DESTROY:
        for (auto& t:tabs) t->dispose();
        tabs.clear();active.reset();
        break;
    case WM_NCDESTROY: {
        HWND old=hwnd;
        SetWindowLongPtrW(old,GWLP_USERDATA,0);
        hwnd=nullptr;
        std::erase_if(app->windows,[this](auto& f){return f.get()==this;});
        if (app->windows.empty()) PostQuitMessage(0);
        return DefWindowProcW(old,msg,w,l);
    }
    }
    return DefWindowProcW(hwnd,msg,w,l);
}

LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
    auto frame=reinterpret_cast<Frame*>(GetWindowLongPtrW(hwnd,GWLP_USERDATA));
    if (msg==WM_NCCREATE) {
        frame=static_cast<Frame*>(((CREATESTRUCTW*)l)->lpCreateParams);
        frame->hwnd=hwnd;
        SetWindowLongPtrW(hwnd,GWLP_USERDATA,(LONG_PTR)frame);
    }
    if (!frame) return DefWindowProcW(hwnd,msg,w,l);
    auto keepAlive=frame->shared_from_this();
    try {return frame->process(msg,w,l);}
    catch (const std::exception& e) {
        auto why=reason(e);
        post([weak=frame->weak_from_this(),why]{if (auto f=weak.lock(); f && f->active) f->active->notice(why);});
        return 0;
    }
}
} // namespace studio
