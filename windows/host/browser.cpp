#include "studio.h"

namespace studio {
namespace {
struct Asset { std::wstring_view path; int number; const char* mime; };
constexpr Asset assets[]={
    {L"index.html",101,"text/html; charset=utf-8"},
    {L"bridge.js",102,"application/javascript; charset=utf-8"},
    {L"article.css",103,"text/css; charset=utf-8"},
    {L"styles.css",104,"text/css; charset=utf-8"},
    {L"windows.css",105,"text/css; charset=utf-8"},
    {L"build/app.js",106,"application/javascript; charset=utf-8"},
    {L"build/katex.min.css",107,"text/css; charset=utf-8"},
    {L"build/mathjax.js",108,"application/javascript; charset=utf-8"},
    {L"build/mermaid.js",109,"application/javascript; charset=utf-8"}
};
void serve(Tab& tab, ICoreWebView2WebResourceRequestedEventArgs* args) {
    ComPtr<ICoreWebView2WebResourceRequest> request;
    check(args->get_Request(&request));
    ComString url,method;
    check(request->get_Uri(&url.value));
    check(request->get_Method(&method.value));
    if (method.str()!=L"GET") return block(args);
    auto address=url.str();
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT context{};
    args->get_ResourceContext(&context);
    if (address.starts_with(Origin)) {
        std::wstring_view key(address);
        key.remove_prefix(wcslen(Origin));
        for (const auto& asset:assets) if (key==asset.path)
            return respond(args,resource(asset.number),asset.mime);
        const auto prefix=L"images/"+wide(tab.doc.key)+L"/image?path=";
        if (key.starts_with(prefix) && (context==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE ||
            context==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH || context==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST)) {
            const auto link=unescapeUrl(utf8(key.substr(prefix.size())));
            auto image=localImage(tab.root,tab.doc.file,link);
            return respond(args,image.data,image.type);
        }
        return block(args);
    }
    if (address.starts_with(L"data:") || address.starts_with(L"blob:")) return;
    if (context==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE && app->store.prefs.value("remote",false) &&
        (address.starts_with(L"https://") || address.starts_with(L"http://"))) return;
    block(args);
}
std::vector<Path> dropped(ICoreWebView2WebMessageReceivedEventArgs* args) {
    ComPtr<ICoreWebView2WebMessageReceivedEventArgs2> v2;
    ComPtr<ICoreWebView2ObjectCollectionView> files;
    check(args->QueryInterface(IID_PPV_ARGS(&v2)),"请更新 WebView2 以支持拖放");
    check(v2->get_AdditionalObjects(&files));
    UINT count=0;
    if (files) files->get_Count(&count);
    std::vector<Path> paths;
    for (UINT i=0;i<count;++i) {
        ComPtr<IUnknown> item;
        ComPtr<ICoreWebView2File> file;
        ComString path;
        if (SUCCEEDED(files->GetValueAtIndex(i,&item)) && SUCCEEDED(item.As(&file)) &&
            SUCCEEDED(file->get_Path(&path.value))) paths.emplace_back(path.str());
    }
    return paths;
}
} // namespace
void respond(ICoreWebView2WebResourceRequestedEventArgs* args, std::string_view data, std::string_view type, int status) {
    std::wstring headers=L"Content-Type: "+wide(type)+L"\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\n";
    if (type.starts_with("image/")) headers+=L"Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n";
    ComPtr<IStream> stream;
    stream.Attach(SHCreateMemStream((const BYTE*)data.data(),(UINT)data.size()));
    ComPtr<ICoreWebView2WebResourceResponse> response;
    check(app->environment->CreateWebResourceResponse(stream.Get(),status,status==200?L"OK":L"Not Found",headers.c_str(),&response));
    check(args->put_Response(response.Get()));
}
void block(ICoreWebView2WebResourceRequestedEventArgs* args) {
    try { respond(args,"","text/plain",404); } catch (...) {}
}
void secureView(ICoreWebView2* view, bool editor) {
    ComPtr<ICoreWebView2Settings> settings;
    check(view->get_Settings(&settings));
    settings->put_IsScriptEnabled(editor);
    settings->put_IsWebMessageEnabled(editor);
    settings->put_AreHostObjectsAllowed(FALSE);
    settings->put_IsZoomControlEnabled(FALSE);
    settings->put_AreDefaultScriptDialogsEnabled(FALSE);
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_AreDevToolsEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    ComPtr<ICoreWebView2Settings4> settings4;
    if (SUCCEEDED(settings.As(&settings4))) {
        settings4->put_AreBrowserAcceleratorKeysEnabled(FALSE);
        settings4->put_IsPasswordAutosaveEnabled(FALSE);
        settings4->put_IsGeneralAutofillEnabled(FALSE);
    }
    ComPtr<ICoreWebView2Settings6> settings6;
    if (SUCCEEDED(settings.As(&settings6))) {
        settings6->put_IsSwipeNavigationEnabled(FALSE);
        settings6->put_IsPinchZoomEnabled(FALSE);
    }
    EventRegistrationToken token{};
    check(view->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* a){return a->put_Handled(TRUE);}).Get(),&token));
    check(view->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>(
        [](ICoreWebView2*,ICoreWebView2PermissionRequestedEventArgs* a){return a->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);}).Get(),&token));
    check(view->add_FrameNavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* a){return a->put_Cancel(TRUE);}).Get(),&token));
    ComPtr<ICoreWebView2_4> v4;
    if (SUCCEEDED(view->QueryInterface(IID_PPV_ARGS(&v4)))) {
        v4->add_DownloadStarting(Callback<ICoreWebView2DownloadStartingEventHandler>(
            [](ICoreWebView2*,ICoreWebView2DownloadStartingEventArgs* a){return a->put_Cancel(TRUE);}).Get(),&token);
    }
    check(view->AddWebResourceRequestedFilter(L"*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL));
}

void Tab::startBrowser() {
    auto weak=weak_from_this();
    loadDeadline=GetTickCount64()+60000;
    SetTimer(owner(),LoadTimer,1000,nullptr);
    auto status=app->environment->CreateCoreWebView2Controller(owner(),
        Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
        [weak](HRESULT hr,ICoreWebView2Controller* instance)->HRESULT {
            auto t=weak.lock();
            if (!t || t->dead || t->plain) {if (instance) instance->Close(); return S_OK;}
            try {
                check(hr,"无法创建编辑器");
                t->attach(instance);
            } catch (const std::exception& e) {
                auto why=reason(e);
                post([weak,why]{if(auto target=weak.lock()) target->fallback(why);});
            }
            return S_OK;
        }).Get());
    if (FAILED(status)) fallback(systemMessage((DWORD)status));
}
void Tab::attach(ICoreWebView2Controller* browser) {
    controller=browser;
    check(controller->get_CoreWebView2(&view));
    secureView(view.Get(),true);
    ComPtr<ICoreWebView2Controller2> v2;
    if (SUCCEEDED(controller.As(&v2))) v2->put_DefaultBackgroundColor(
        isDark(app->theme())?COREWEBVIEW2_COLOR{255,36,38,41}:COREWEBVIEW2_COLOR{255,255,255,255});
    EventRegistrationToken token{};
    auto weak=weak_from_this();
    check(view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [weak](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* a)->HRESULT {
            ComString uri;
            auto t=weak.lock();
            if (!t || t->navStarted || FAILED(a->get_Uri(&uri.value)) || uri.str()!=EntryUrl) return a->put_Cancel(TRUE);
            t->navStarted=true;
            return S_OK;
        }).Get(),&token));
    check(view->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(
        [weak](ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* a)->HRESULT {
            try {
                if (auto t=weak.lock()) serve(*t,a);
                else block(a);
            } catch (...) {block(a);}
            return S_OK;
        }).Get(),&token));
    check(view->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
        [weak](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* a)->HRESULT {
            ComString source,text;
            if (FAILED(a->get_Source(&source.value)) || source.str()!=EntryUrl ||
                FAILED(a->get_WebMessageAsJson(&text.value))) return S_OK;
            int seq=0;
            try {
                auto message=Json::parse(utf8(text.value));
                seq=message.value("seq",0);
                auto paths=message.value("key","")=="drop"?dropped(a):std::vector<Path>{};
                // File pickers, printing and other nested message loops must start
                // after the WebView2 event callback has returned.
                post([weak,message=std::move(message),paths=std::move(paths)]() mutable {
                    if (auto tab=weak.lock(); tab && !tab->dead && !tab->plain) tab->receive(std::move(message),std::move(paths));
                });
            } catch(const std::exception& e) {
                if (auto t=weak.lock()) t->reply(seq,nullptr,reason(e));
            }
            return S_OK;
        }).Get(),&token));
    check(controller->add_AcceleratorKeyPressed(Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>(
        [weak](ICoreWebView2Controller*,ICoreWebView2AcceleratorKeyPressedEventArgs* a)->HRESULT {
            COREWEBVIEW2_KEY_EVENT_KIND kind{};
            a->get_KeyEventKind(&kind);
            if (kind!=COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && kind!=COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN) return S_OK;
            UINT key=0; a->get_VirtualKey(&key);
            if (auto tab=weak.lock()) if (auto frame=tab->parent.lock()) {
                if (frame->shortcut(key,GetKeyState(VK_CONTROL)<0,GetKeyState(VK_SHIFT)<0,GetKeyState(VK_MENU)<0))
                    a->put_Handled(TRUE);
            }
            return S_OK;
        }).Get(),&token));
    check(view->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>(
        [weak](ICoreWebView2*,ICoreWebView2ProcessFailedEventArgs* a)->HRESULT {
            COREWEBVIEW2_PROCESS_FAILED_KIND kind{};
            a->get_ProcessFailedKind(&kind);
            if (kind==COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED ||
                kind==COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED) {
                post([weak]{if (auto t=weak.lock()) t->fallback("排版进程已退出，已切换到 Windows 原生编辑器。");});
            }
            return S_OK;
        }).Get(),&token));
    position();
    check(view->Navigate(EntryUrl));
}

void Tab::snapshot(Snapshot done) {
    if (plain) {done(plain->snapshot());return;}
    if (!view || !ready) {
        if (doc.dirty) {done(nullptr);return;}
        done(Json{{"id",doc.key},{"text",doc.base.body},{"images",Json::array()}});
        return;
    }
    const auto weak=weak_from_this();
    auto handler=Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
        [weak,done](HRESULT hr,LPCWSTR result)->HRESULT {
            Json data;
            try { if (SUCCEEDED(hr) && result) data=Json::parse(utf8(result)); } catch (...) {}
            post([weak,done,data=std::move(data)]() mutable {
                auto t=weak.lock();
                if (t && !t->dead) done(std::move(data));
            });
            return S_OK;
        });
    if (FAILED(view->ExecuteScript(L"window.studioSaveData()",handler.Get()))) done(nullptr);
}
} // namespace studio
