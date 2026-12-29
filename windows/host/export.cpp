#include "studio.h"
#include <cmath>

namespace studio {
namespace {
Path pandoc() {
    std::vector<Path> dirs={knownFolder(FOLDERID_LocalAppData)/"Pandoc",knownFolder(FOLDERID_ProgramFiles)/"Pandoc"};
    std::wstring path(32768,0);
    auto n=GetEnvironmentVariableW(L"PATH",path.data(),(DWORD)path.size());
    if (n<path.size()) {
        path.resize(n);
        std::wstring_view left(path);
        while (!left.empty()) {
            auto sep=left.find(';');
            auto value=trim(left.substr(0,sep));
            if (value.size()>1 && value.front()=='"' && value.back()=='"') value=value.substr(1,value.size()-2);
            Path dir(value);
            if (dir.is_absolute() && !value.starts_with(L"\\\\")) dirs.push_back(dir);
            if (sep==left.npos) break;
            left.remove_prefix(sep+1);
        }
    }
    std::error_code ec;
    for (auto& dir:dirs) if (fs::is_regular_file(dir/"pandoc.exe",ec)) return dir/"pandoc.exe";
    throw Error("此格式需要安装 Pandoc。Word、PDF、HTML、PNG 和 TXT 可以直接导出。");
}
void convert(const std::string& type, const std::string& markdown, const Destination& dest) {
    auto exe=pandoc();
    auto folder=fs::temp_directory_path()/("mdstudio-"+id());
    if (!fs::create_directory(folder)) throw Error("无法准备临时导出目录。");
    auto input=folder/L"document.md",output=folder/L"output",diagnostics=folder/L"errors.txt";
    Finally cleanup{[&]{DeleteFileW(input.c_str());DeleteFileW(output.c_str());DeleteFileW(diagnostics.c_str());RemoveDirectoryW(folder.c_str());}};
    atomicWrite(input,markdown,false);
    SECURITY_ATTRIBUTES inheritable{sizeof(inheritable),nullptr,TRUE};
    Handle in(CreateFileW(input.c_str(),GENERIC_READ,FILE_SHARE_READ,&inheritable,OPEN_EXISTING,0,nullptr));
    Handle out(CreateFileW(output.c_str(),GENERIC_WRITE,FILE_SHARE_READ,&inheritable,CREATE_NEW,0,nullptr));
    Handle err(CreateFileW(diagnostics.c_str(),GENERIC_WRITE,FILE_SHARE_READ,&inheritable,CREATE_NEW,0,nullptr));
    if (!in || !out || !err) fail("无法创建导出文件");
    STARTUPINFOEXW startup{};
    startup.StartupInfo.cb=sizeof(startup);
    startup.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput=in.value;startup.StartupInfo.hStdOutput=out.value;startup.StartupInfo.hStdError=err.value;
    SIZE_T bytes=0;
    InitializeProcThreadAttributeList(nullptr,1,0,&bytes);
    std::vector<char> attributes(bytes);
    startup.lpAttributeList=(LPPROC_THREAD_ATTRIBUTE_LIST)attributes.data();
    if (!InitializeProcThreadAttributeList(startup.lpAttributeList,1,0,&bytes)) fail("无法准备 Pandoc");
    Finally release{[&]{DeleteProcThreadAttributeList(startup.lpAttributeList);}};
    HANDLE handles[]={in.value,out.value,err.value};
    if (!UpdateProcThreadAttribute(startup.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,handles,sizeof(handles),nullptr,nullptr))
        fail("无法准备 Pandoc 输入");
    auto format=type=="tex"?L"latex"s:wide(type);
    auto command=L"\""+exe.wstring()+L"\" --sandbox -f markdown+tex_math_dollars+tex_math_single_backslash+pipe_tables+task_lists+strikeout-raw_tex"
        L" -t "+format+L" --standalone --wrap=none -o -";
    PROCESS_INFORMATION pi{};
    if (!CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,
                        nullptr,folder.c_str(),&startup.StartupInfo,&pi)) fail("启动 Pandoc 失败");
    Handle process(pi.hProcess),thread(pi.hThread);
    in.reset(); out.reset(); err.reset();
    if (WaitForSingleObject(process.value,90000)!=WAIT_OBJECT_0) {
        TerminateProcess(process.value,1);
        WaitForSingleObject(process.value,5000);
        throw Error("Pandoc 转换超时。");
    }
    DWORD status=0;
    GetExitCodeProcess(process.value,&status);
    if (status!=0 || !fs::file_size(output)) {
        auto details=readFile(diagnostics,4*MiB);
        throw Error(details.empty()?"Pandoc 导出失败。":utf8(wide(details).substr(0,450)));
    }
    dest.write(readFile(output,512*MiB));
}
Bytes readStream(IStream* stream) {
    LARGE_INTEGER offset{};
    check(stream->Seek(offset,STREAM_SEEK_SET,nullptr));
    Bytes data;
    std::array<char,65536> buffer{};
    while (true) {
        ULONG n=0;
        check(stream->Read(buffer.data(),(ULONG)buffer.size(),&n));
        if (!n) break;
        data.append(buffer.data(),n);
    }
    if (!data.starts_with("%PDF-")) throw Error("未能生成有效的 PDF。");
    return data;
}
bool printOptions(HWND owner, ICoreWebView2PrintSettings* settings) {
    PRINTDLGW dlg{sizeof(dlg)};
    dlg.hwndOwner=owner;
    dlg.Flags=PD_USEDEVMODECOPIESANDCOLLATE|PD_NOSELECTION|PD_HIDEPRINTTOFILE;
    dlg.nMinPage=1;dlg.nMaxPage=65535;dlg.nCopies=1;dlg.nFromPage=1;dlg.nToPage=1;
    Finally free{[&]{if (dlg.hDevNames) GlobalFree(dlg.hDevNames);if (dlg.hDevMode) GlobalFree(dlg.hDevMode);}};
    if (!PrintDlgW(&dlg)) {
        if (CommDlgExtendedError()) throw Error("无法打开打印设置。请检查可用的打印机。");
        return false;
    }
    ComPtr<ICoreWebView2PrintSettings2> opts;
    check(settings->QueryInterface(IID_PPV_ARGS(&opts)));
    auto names=(DEVNAMES*)GlobalLock(dlg.hDevNames);
    if (!names) throw Error("无法获取打印机名称。");
    auto printer=std::wstring((wchar_t*)names+names->wDeviceOffset);
    GlobalUnlock(dlg.hDevNames);
    check(opts->put_PrinterName(printer.c_str()));
    if (dlg.Flags&PD_PAGENUMS) {
        auto pages=std::to_wstring(dlg.nFromPage)+L"-"+std::to_wstring(dlg.nToPage);
        check(opts->put_PageRanges(pages.c_str()));
    }
    auto dev=(DEVMODEW*)GlobalLock(dlg.hDevMode);
    if (dev) {
        if (dev->dmFields&DM_COPIES) opts->put_Copies(dev->dmCopies);
        if (dev->dmOrientation==DMORIENT_LANDSCAPE) opts->put_Orientation(COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE);
        if (dev->dmColor==DMCOLOR_MONOCHROME) opts->put_ColorMode(COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE);
        if (dev->dmFields&DM_DUPLEX) opts->put_Duplex(dev->dmDuplex==DMDUP_HORIZONTAL?COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE:
            dev->dmDuplex==DMDUP_VERTICAL?COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE:COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED);
        GlobalUnlock(dlg.hDevMode);
    }
    return true;
}
} // namespace

std::string exportTitle(const std::string& type) {
    static const std::map<std::string,std::string> labels{{"pdf","PDF"},{"html","HTML"},{"png","PNG 图片"},{"txt","纯文本"},
        {"docx","Word"},{"zip","作业包 (Word 和 PDF)"},{"epub","EPUB"},{"tex","LaTeX"},{"odt","OpenDocument"},{"print","打印"},
        {"mdcourse","Markdown Studio 课程方案"}};
    if (!labels.contains(type)) throw Error("不支持的导出类型。");
    return labels.at(type);
}

// A separate, script-disabled document is rendered entirely from memory. It
// never shares the editor's message bridge or access to local image handles.
class ExportJob : public std::enable_shared_from_this<ExportJob> {
    std::weak_ptr<Tab> owner;
    int seq;
    Destination file;
    std::string type,html,paper;
    Bytes docx;
    bool printLayout=false;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    bool finished=false;
    static constexpr auto url=L"https://mdstudio-output.invalid/document.html";
public:
    ExportJob(TabPtr tab,int request,Path dest,std::string fmt)
        :owner(tab),seq(request),file(std::move(dest)),type(std::move(fmt)) {}
    ~ExportJob(){if(controller) controller->Close();}
    void finish(std::string error={},bool cancel=false) {
        if (finished) return;
        finished=true;
        post([job=shared_from_this(),error=std::move(error),cancel] {
            if (auto tab=job->owner.lock()) {
                Json data=nullptr;
                if (!cancel) data=job->type=="print"?Json{{"printed",true}}:Json{{"file",pathString(job->file.path)}};
                if (!cancel && error.empty() && !job->file.path.empty()) tab->lastExport=job->file.path;
                tab->reply(job->seq,std::move(data),error);
                tab->exporting.reset();
            }
        });
    }
    HRESULT guard(const Task& action) {
        try { if (!finished) action(); } catch (const std::exception& e) {finish(reason(e));}
        return S_OK;
    }
    void begin(Json data) {
        if (type=="mdcourse") {
            const auto& text=data.at("text").get_ref<const std::string&>();
            if (text.size()>32768 || Json::parse(text).value("kind","")!="MarkdownStudio/course/1")
                throw Error("课程方案格式无效。");
            file.write(text);
            finish();
            return;
        }
        if (type=="zip" || (type=="docx" && data.contains("body64"))) {
            const auto& content=data.at("body64").get_ref<const std::string&>();
            if (content.size()>128*MiB) throw Error("Word 文档过大，请压缩图片后再导出。");
            docx=fromBase64(content);
            if (!docx.starts_with("PK\x03\x04")) throw Error("未能生成有效的 Word 文档。");
            if (type=="docx") {file.write(docx);finish();return;}
        }
        if (type=="txt" || type=="html") {
            const auto& value=data.at(type=="txt"?"text":"html").get_ref<const std::string&>();
            file.write(value);
            finish();
            return;
        }
        if (type!="pdf" && type!="png" && type!="print" && type!="zip") {
            background([fmt=type,path=file,content=data.at("markdown").get<std::string>()] {
                convert(fmt,content,path);return Json(true);
            },[weak=weak_from_this()](Json,std::string error){if (auto job=weak.lock()) job->finish(error);});
            return;
        }
        html=std::move(data.at("html").get_ref<std::string&>());
        // Only the off-screen PNG copy needs to ignore the classic Windows scroll bar.
        if (type=="png") {
            const auto at=html.find("</head>");
            if (at!=html.npos) html.insert(at,"<style>html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style>");
        }
        paper=data.value("paper","A4");
        printLayout=data.value("printLayout",false);
        check(app->environment->CreateCoreWebView2Controller(owner.lock()->owner(),
            Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
            [weak=weak_from_this()](HRESULT hr,ICoreWebView2Controller* instance)->HRESULT {
                if (auto job=weak.lock()) job->guard([&]{check(hr);job->attach(instance);});
                return S_OK;
            }).Get()));
    }
    void attach(ICoreWebView2Controller* instance) {
        controller=instance;
        // PNG capture needs a live compositor. Position its child outside the
        // client area so producing a frame doesn't replace or flash the editor.
        controller->put_Bounds({-1100,0,-100,500});
        controller->put_IsVisible(type=="png");
        check(controller->get_CoreWebView2(&view));
        secureView(view.Get(),false);
        EventRegistrationToken token{};
        auto weak=weak_from_this();
        check(view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args)->HRESULT {
                ComString uri;args->get_Uri(&uri.value);
                return uri.str()==url?S_OK:args->put_Cancel(TRUE);
            }).Get(),&token));
        check(view->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(
            [weak](ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* args)->HRESULT {
                try {
                    auto job=weak.lock();
                    ComPtr<ICoreWebView2WebResourceRequest> req;check(args->get_Request(&req));
                    ComString uri;check(req->get_Uri(&uri.value));
                    auto address=uri.str();
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT kind{};args->get_ResourceContext(&kind);
                    if (job && address==url && kind==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT) respond(args,job->html,"text/html; charset=utf-8");
                    else if (address.starts_with(L"data:")) return S_OK;
                    else if (!(kind==COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE && app->store.prefs.value("remote",false) &&
                               (address.starts_with(L"https://") || address.starts_with(L"http://")))) block(args);
                } catch (...) {block(args);}
                return S_OK;
            }).Get(),&token));
        check(view->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [weak](ICoreWebView2*,ICoreWebView2NavigationCompletedEventArgs* args)->HRESULT {
                BOOL ok=FALSE; args->get_IsSuccess(&ok);
                post([weak,ok]{ if (auto job=weak.lock()) job->guard([&] {
                    if (!ok) throw Error("无法载入导出内容。");
                    if (job->type=="png") job->png(); else job->print();
                });});
                return S_OK;
            }).Get(),&token));
        check(view->Navigate(url));
    }
    void cdp(LPCWSTR method, const Json& args, std::function<void(ExportJob&,const Json&)> next) {
        check(view->CallDevToolsProtocolMethod(method,wide(args.dump()).c_str(),
            Callback<ICoreWebView2CallDevToolsProtocolMethodCompletedHandler>(
            [weak=weak_from_this(),next](HRESULT hr,LPCWSTR result)->HRESULT {
                if (auto job=weak.lock()) job->guard([&] {
                    check(hr,"无法生成图片");
                    if (!result) throw Error("未获得图片数据。");
                    next(*job,Json::parse(utf8(result)));
                });
                return S_OK;
            }).Get()));
    }
    void png() {
        cdp(L"Emulation.setDeviceMetricsOverride",Json{{"width",1000},{"height",400},{"deviceScaleFactor",1},{"mobile",false}},
            [](ExportJob& job,const Json&) {
                job.cdp(L"Page.getLayoutMetrics",Json::object(),[](ExportJob& task,const Json& result) {
                    auto& size=result.at("cssContentSize");
                    double x=std::ceil(size.at("width").get<double>()),y=std::ceil(size.at("height").get<double>());
                    if (x>16000 || y>16000 || x*y>32e6) throw Error("文稿太长，无法放入单张图片。请改为导出 PDF。");
                    Json clip={{"x",0},{"y",0},{"width",x},{"height",y},{"scale",1}};
                    task.cdp(L"Page.captureScreenshot",Json{{"format","png"},{"captureBeyondViewport",true},{"clip",clip}},
                        [](ExportJob& finishedJob,const Json& response) {
                            auto bytes=fromBase64(response.at("data").get_ref<const std::string&>());
                            if (!bytes.starts_with("\x89PNG")) throw Error("未生成有效的 PNG 图片。");
                            finishedJob.file.write(bytes);
                            finishedJob.finish();
                        });
                });
            });
    }
    void print() {
        ComPtr<ICoreWebView2Environment6> env;
        ComPtr<ICoreWebView2_16> output;
        check(app->environment.As(&env));check(view.As(&output),"请更新 WebView2 以使用打印功能");
        ComPtr<ICoreWebView2PrintSettings> prefs;
        check(env->CreatePrintSettings(&prefs));
        prefs->put_ShouldPrintBackgrounds(TRUE);
        prefs->put_ShouldPrintHeaderAndFooter(FALSE);
        prefs->put_PageWidth(paper=="A5"?148/25.4:paper=="Letter"?8.5:210/25.4);
        prefs->put_PageHeight(paper=="A5"?210/25.4:paper=="Letter"?11:297/25.4);
        prefs->put_MarginLeft(printLayout?0:.6);prefs->put_MarginRight(printLayout?0:.6);
        prefs->put_MarginTop(printLayout?0:.65);prefs->put_MarginBottom(printLayout?0:.7);
        if (type=="print") {
            owner.lock()->exportDeadline=0;
            if (!printOptions(owner.lock()->owner(),prefs.Get())) {finish({},true);return;}
            owner.lock()->exportDeadline=GetTickCount64()+120000;
            check(output->Print(prefs.Get(),Callback<ICoreWebView2PrintCompletedHandler>(
                [weak=weak_from_this()](HRESULT hr,COREWEBVIEW2_PRINT_STATUS status)->HRESULT {
                    if (auto job=weak.lock()) job->finish(SUCCEEDED(hr) && status==COREWEBVIEW2_PRINT_STATUS_SUCCEEDED?"":"打印失败，请检查打印机设置。");
                    return S_OK;
                }).Get()));
        } else {
            check(output->PrintToPdfStream(prefs.Get(),Callback<ICoreWebView2PrintToPdfStreamCompletedHandler>(
                [weak=weak_from_this()](HRESULT hr,IStream* stream)->HRESULT {
                    if (auto job=weak.lock()) job->guard([&] {
                        check(hr,"PDF 导出失败");
                        if (!stream) throw Error("没有获得 PDF 内容。");
                        auto pdf=readStream(stream);
                        if (job->type=="zip") job->file.write(submissionZip(utf8(job->file.path.stem().wstring()),job->docx,pdf));
                        else job->file.write(pdf);
                        job->finish();
                    });
                    return S_OK;
                }).Get()));
        }
    }
};
void Tab::checkExport() {
    if (exporting && exportDeadline && GetTickCount64()>exportDeadline)
        exporting->finish("导出超时。请检查图片或打印机，然后重试。");
}
void Tab::exportFile(int seq, Json data) {
    if (exporting) throw Error("请等待上一次导出完成。");
    if (data.contains("id") && data.at("id")!=doc.key) throw Error("文稿已切换，请重新导出。");
    auto type=data.at("type").get<std::string>();
    exportTitle(type);
    Path file;
    if (type!="print") {
        auto base=doc.file.empty()?(root.empty()?knownFolder(FOLDERID_Documents):root):doc.file.parent_path();
        auto stem=doc.file.empty()?wide(safeFilename(doc.name())):doc.file.stem().wstring();
        if (data.contains("name")) stem=wide(safeFilename(data.at("name").get_ref<const std::string&>()));
        file=chooseSave(owner(),base/(stem+L"."+wide(type)),type);
        if (file.empty()) {reply(seq);return;}
        if (lower(file.extension().wstring())!=L"."+wide(type)) throw Error("请使用 ."+type+" 文件扩展名。");
        if (app->find(file)) throw Error("导出文件不能覆盖已打开的文稿。");
    }
    exporting=std::make_shared<ExportJob>(shared_from_this(),seq,file,type);
    exportDeadline=GetTickCount64()+120000;
    SetTimer(owner(),ExportTimer,1000,nullptr);
    try {exporting->begin(std::move(data));}
    catch (...) {exporting.reset();throw;}
}
} // namespace studio
