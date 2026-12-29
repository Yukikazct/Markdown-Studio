#include "studio.h"
#ifndef STUDIO_NATIVE_ONLY
#include <WebView2EnvironmentOptions.h>
#endif
#include <gdiplus.h>
#include <richedit.h>
#include <shellapi.h>

namespace studio {
App* app=nullptr;
UINT findMessage=0;
namespace {
constexpr UINT taskMessage=WM_APP+34;
constexpr ULONG_PTR openFilesMessage=0x4d445332;
std::mutex taskLock;
std::deque<Task> tasks;
HWND currentDispatcher=nullptr;
std::vector<std::wstring> arguments() {
    int count=0;
    auto argv=CommandLineToArgvW(GetCommandLineW(),&count);
    std::vector<std::wstring> result(argv+1,argv+count);
    LocalFree(argv);
    return result;
}
void protect(Task action) {
    try { action(); }
    catch (const std::exception& e) {
        auto frame=app?app->current():nullptr;
        if (frame && frame->active) frame->active->notice(reason(e));
        else alert(nullptr,reason(e));
    }
}
LRESULT CALLBACK dispatchProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
    if (msg==WM_TIMER && w==LoadTimer) {
        KillTimer(hwnd,LoadTimer);
        if (app && !app->launched) post([]{app->launch(true,HRESULT_FROM_WIN32(ERROR_TIMEOUT));});
        return 0;
    }
    if (msg==taskMessage) {
        Task action;
        {
            std::lock_guard guard(taskLock);
            if (tasks.empty()) return 0;
            action=std::move(tasks.front());
            tasks.pop_front();
        }
        protect(std::move(action));
        return 0;
    }
    if (msg==WM_COPYDATA) {
        auto packet=(const COPYDATASTRUCT*)l;
        if (!packet || packet->dwData!=openFilesMessage || !packet->lpData ||
            !packet->cbData || packet->cbData>2*MiB) return 0;
        try {
            auto data=Json::parse((char*)packet->lpData,(char*)packet->lpData+packet->cbData);
            if (!data.is_array()) return 0;
            std::vector<Path> files;
            for (const auto& item:data) {
                auto file=pathOf(item);
                if (file.is_absolute() && !file.native().starts_with(L"\\\\") && markdown(file)) files.push_back(file);
            }
            post([files]{app->files(files);});
            return 1;
        } catch (...) { return 0; }
    }
    return DefWindowProcW(hwnd,msg,w,l);
}
bool existingWindow(const std::wstring& cls, const std::vector<Path>& files) {
    HWND previous=FindWindowExW(HWND_MESSAGE,nullptr,cls.c_str(),nullptr);
    if (!previous) return false;
    Json values=Json::array();
    for (auto& file:files) values.push_back(pathString(file));
    auto data=values.dump();
    DWORD pid=0;
    GetWindowThreadProcessId(previous,&pid);
    AllowSetForegroundWindow(pid);
    COPYDATASTRUCT packet{openFilesMessage,(DWORD)data.size(),data.data()};
    DWORD_PTR delivered=0;
    if (!SendMessageTimeoutW(previous,WM_COPYDATA,0,(LPARAM)&packet,SMTO_ABORTIFHUNG|SMTO_BLOCK,6000,&delivered) || !delivered)
        throw Error("另一个 Markdown Studio 窗口没有响应，请稍后重试。");
    return true;
}
void registerClass(HINSTANCE instance, const wchar_t* name, WNDPROC proc) {
    WNDCLASSEXW wc{sizeof(wc)};
    wc.hInstance=instance;
    wc.lpfnWndProc=proc;
    wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));
    wc.hIconSm=(HICON)LoadImageW(instance,MAKEINTRESOURCEW(1),IMAGE_ICON,16,16,LR_DEFAULTCOLOR);
    wc.lpszClassName=name;
    if (!RegisterClassExW(&wc)) fail("无法创建窗口类");
}
int run(HINSTANCE instance) {
    auto args=arguments();
    Path profile=knownFolder(FOLDERID_LocalAppData)/L"Markdown Studio";
    bool isolated=false, plain=false;
#ifdef STUDIO_NATIVE_ONLY
    plain=true;
#endif
    std::vector<Path> files;
    for (size_t i=0;i<args.size();++i) {
        auto& arg=args[i];
        if (arg==L"--native") plain=true;
        else if (arg.starts_with(L"--user-data-dir=") || (arg==L"--user-data-dir" && i+1<args.size())) {
            auto dir=arg==L"--user-data-dir"?args[++i]:arg.substr(16);
            if (!dir.empty()) {profile=fs::absolute(dir); isolated=true;}
        } else if (!arg.starts_with(L"-") && markdown(arg)) files.push_back(fs::absolute(arg).lexically_normal());
    }
    auto token=wide(sha256(utf8(lower(actual(profile).wstring()))).substr(0,24));
    auto cls=L"MarkdownStudio.Dispatch."+token+(plain?L".native":L".studio");
    Handle mutex(CreateMutexW(nullptr,FALSE,(L"Local\\"+cls).c_str()));
    if (!mutex) fail("无法初始化应用");
    if (GetLastError()==ERROR_ALREADY_EXISTS) {
        for (int i=0;i<40;++i) {
            if (existingWindow(cls,files)) return 0;
            Sleep(50);
        }
    }
    App application(profile);
    app=&application;
    application.isolated=isolated;
    STARTUPINFOW launchInfo{sizeof(launchInfo)};
    GetStartupInfoW(&launchInfo);
    application.hidden=isolated && (launchInfo.dwFlags&STARTF_USESHOWWINDOW) && launchInfo.wShowWindow==SW_HIDE;
    application.nativeOnly=plain;
    application.startup=std::move(files);
    application.systemDark=windowsDark();
    registerClass(instance,cls.c_str(),dispatchProc);
    registerClass(instance,FrameClass,windowProc);
    currentDispatcher=application.dispatcher=CreateWindowExW(0,cls.c_str(),L"",0,0,0,0,0,HWND_MESSAGE,nullptr,instance,nullptr);
    if (!currentDispatcher) fail("无法创建应用消息窗口");
    findMessage=RegisterWindowMessageW(FINDMSGSTRINGW);
    application.start();
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) {
        auto frame=application.current();
        if (frame && frame->active && frame->active->plain) {
            auto control=frame->active->plain;
            if (control->isDialog(msg)) continue;
            // Consume accelerator keydowns before TranslateMessage synthesizes
            // a second WM_CHAR (Ctrl+I is a tab, Ctrl+Z would undo twice).
            if ((msg.hwnd==control->editor || msg.hwnd==control->reader) && (msg.message==WM_KEYDOWN || msg.message==WM_SYSKEYDOWN) &&
                frame->shortcut((UINT)msg.wParam,GetKeyState(VK_CONTROL)<0,GetKeyState(VK_SHIFT)<0,GetKeyState(VK_MENU)<0)) continue;
        }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    {
        std::lock_guard guard(taskLock);
        currentDispatcher=nullptr;
        tasks.clear();
    }
    DestroyWindow(application.dispatcher);
    app=nullptr;
    return (int)msg.wParam;
}
} // namespace

void post(Task task) {
    std::lock_guard guard(taskLock);
    if (!currentDispatcher) return;
    tasks.push_back(std::move(task));
    PostMessageW(currentDispatcher,taskMessage,0,0);
}
void background(std::function<Json()> work, std::function<void(Json,std::string)> complete) {
    std::thread([work=std::move(work),complete=std::move(complete)] {
        Json result;
        std::string error;
        try { result=work(); } catch (const std::exception& e) { error=reason(e); }
        post([complete,result=std::move(result),error]() mutable {complete(std::move(result),error);});
    }).detach();
}
bool windowsDark() {
    DWORD light=1, size=sizeof(light);
    RegGetValueW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
                 L"AppsUseLightTheme",RRF_RT_REG_DWORD,nullptr,&light,&size);
    return light==0;
}
bool isDark(std::string_view theme) { return theme=="dark" || theme=="blue"; }
std::string App::theme() const {
    auto name=store.prefs.value("theme","auto");
    return name=="auto"?(systemDark?"dark":"light"):name;
}
void App::updateTheme() {
    systemDark=windowsDark();
    for (auto& win:windows) win->themeChanged();
    for (auto& t:tabs()) t->send("nativeTheme",systemDark);
}
void App::preferences(Tab& owner, const Json& data) {
    store.change(data);
    if (data.contains("theme")) for (auto& win:windows) win->themeChanged();
    for (auto& t:tabs()) if (t.get()!=&owner) t->send("preferences",data);
}
void App::start() {
#ifdef STUDIO_NATIVE_ONLY
    launch(true);
#else
    if (nativeOnly) { launch(true); return; }
    SetTimer(dispatcher,LoadTimer,20000,nullptr);
    auto options=Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
    options->put_Language(L"zh-CN");
    constexpr auto flags=L"--disable-background-networking --autoplay-policy=user-gesture-required";
#ifdef STUDIO_INTEGRATION
    // Elevated WebView2 hosts ignore browser flags from environment variables.
    // Only this test binary sets up a debugging endpoint itself.
    if (!isolated || !fs::exists(store.folder/L"test-only")) throw Error("Missing isolated test profile.");
    const auto testFlags=std::wstring(flags)+L" --remote-debugging-port=0 --disable-background-timer-throttling"
        L" --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
    options->put_AdditionalBrowserArguments(testFlags.c_str());
#else
    options->put_AdditionalBrowserArguments(flags);
#endif
    auto result=CreateCoreWebView2EnvironmentWithOptions(nullptr,(store.folder/L"WebView2").c_str(),options.Get(),
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
        [](HRESULT hr,ICoreWebView2Environment* env)->HRESULT {
            if (!app || app->launched) return S_OK;
            if (SUCCEEDED(hr)) app->environment=env;
            post([hr]{app->launch(!app->environment,hr);});
            return S_OK;
        }).Get());
    if (FAILED(result)) launch(true,result);
#endif
}
void App::launch(bool fallback, HRESULT reason) {
    if (launched) return;
    KillTimer(dispatcher,LoadTimer);
    launched=true;
    const bool missingRuntime=fallback && !nativeOnly;
    nativeOnly=nativeOnly || fallback;
    auto frame=newWindow(nativeOnly);
    std::vector<Path> initial;
    startup.swap(initial);
    files(initial);
    if (frame->tabs.empty()) {
        bool blank=store.prefs.value("startBlank",false);
        frame->add(blank?Document::untitled():nativeOnly?manual(true):Document::untitled({},"开始"),{},!blank);
    }
    frame->show();
    if (missingRuntime) {
        std::string text="暂时无法启动 WebView2，已进入 Windows 原生编辑模式。请尝试关闭后重新打开，或安装、修复 Microsoft Edge WebView2 运行时。";
        if (FAILED(reason)) {
            char code[16]{};
            sprintf_s(code,"0x%08X",static_cast<unsigned int>(reason));
            text+="\n\n"+systemMessage(static_cast<DWORD>(reason))+" ("+code+")";
        }
        alert(frame->hwnd,text);
    }
}
FramePtr App::newWindow(bool plain) {
    auto frame=std::make_shared<Frame>();
    frame->plain=plain || nativeOnly;
    frame->create();
    windows.push_back(frame);
    last=frame;
    return frame;
}
FramePtr App::current() const {
    auto win=last.lock();
    if (win && win->hwnd) return win;
    return windows.empty()?nullptr:windows.back();
}
std::vector<TabPtr> App::tabs() const {
    std::vector<TabPtr> all;
    for (auto& frame:windows) all.insert(all.end(),frame->tabs.begin(),frame->tabs.end());
    return all;
}
std::set<std::string> App::active() const {
    std::set<std::string> set;
    for (auto& tab:tabs()) {
        set.insert(tab->doc.key);
        if (!tab->doc.recoveredFrom.empty()) set.insert(tab->doc.recoveredFrom);
    }
    return set;
}
TabPtr App::find(const Path& file, const Tab* except) const {
    if (!file.empty()) for (auto& tab:tabs())
        if (tab.get()!=except && samePath(tab->doc.file,file)) return tab;
    return nullptr;
}
void App::files(const std::vector<Path>& paths) {
    if (!launched) {startup.insert(startup.end(),paths.begin(),paths.end());return;}
    auto win=current();
    if (!win) return;
    if (paths.empty() && win->active) win->show();
    for (auto& file:paths) {
        try { open(win,file); }
        catch (const std::exception& e) { alert(win->hwnd,reason(e)); }
    }
}
void App::open(FramePtr frame, const Path& file, const std::string& encoding, Path root, int line, std::string anchor) {
    if (auto other=find(file)) {
        if (auto parent=other->parent.lock()) parent->select(other);
        if (!encoding.empty()) other->reopen(encoding);
        else if (line || !anchor.empty()) other->send("jump",Json{{"line",line},{"anchor",anchor}});
        return;
    }
    if (!frame || frame->closing) throw Error("窗口正在关闭。");
    auto doc=Document::open(file,encoding);
    if (root.empty() || !inside(root,file)) root=file.parent_path();
    auto tab=frame->active;
    if (tab && tab->welcome && !tab->doc.dirty && !tab->busy && !tab->exporting)
        tab->setDocument(std::move(doc),root,line,anchor);
    else frame->add(std::move(doc),root,false,line,anchor);
    remember(file);
    frame->show();
}
Document App::manual(bool native) const {
    return Document::untitled(std::string(resource(native?ResourceNativeManual:ResourceManual)),"快速入门");
}
void App::example(FramePtr frame) {
    auto dir=store.folder/L"示例";
    fs::create_directories(dir);
    const auto file=dir/L"读懂正态分布.md", image=dir/L"正态分布.svg";
    if (!fs::exists(file)) atomicWrite(file,resource(ResourceExample),false);
    if (!fs::exists(image)) atomicWrite(image,resource(ResourceGraph),false);
    open(frame,file);
}
void App::remember(const Path& file) {
    if (!store.prefs.value("rememberRecent",true)) return;
    if (!isolated) SHAddToRecentDocs(SHARD_PATHW,file.c_str());
    try {store.addRecent(file);} catch (...) { /* Saving a document must not depend on keeping recents. */ }
}
void App::refresh() {
    for (auto& tab:tabs()) {
        auto data=tab->doc.info();
        data["root"]=pathString(tab->root);
        tab->send("refreshLibrary",data);
    }
    for (auto& win:windows) win->refresh();
}
} // namespace studio

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int) {
    using namespace studio;
    try {
        check(OleInitialize(nullptr));
        Finally ole{[]{OleUninitialize();}};
        INITCOMMONCONTROLSEX controls{sizeof(controls),ICC_STANDARD_CLASSES|ICC_WIN95_CLASSES};
        InitCommonControlsEx(&controls);
        Gdiplus::GdiplusStartupInput gdiplus;
        ULONG_PTR token{};
        Gdiplus::GdiplusStartup(&token,&gdiplus,nullptr);
        Finally shutdown{[&]{Gdiplus::GdiplusShutdown(token);}};
        SetCurrentProcessExplicitAppUserModelID(L"MarkdownStudio.Windows.Desktop");
        return run(instance);
    } catch (const std::exception& e) {alert(nullptr,reason(e));return 1;}
}
