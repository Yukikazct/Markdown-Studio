#include "studio.h"
#include <richedit.h>

namespace studio {
namespace {
void verify(bool ok, std::string_view message) { if (!ok) throw Error(std::string(message)); }
void captureFrame(const FramePtr& frame,const Path& file,bool full);
}

void nativeRoundTrip(const Path& dir) {
    auto file=dir/L"纯文本存盘.md";
    const auto original="# 原生编辑\r\n\r\n第一段\n第二段\r第三段"s;
    atomicWrite(file,original);
    auto frame=app->newWindow(true);
    auto tab=frame->add(Document::open(file),dir);
    verify(tab->plain && !tab->view,"RichEdit not initialized");
    auto editor=tab->plain->editor;
    wchar_t type[128]{};
    GetClassNameW(editor,type,128);
    verify(lower(type)==L"richedit50w","Unexpected native control");
    verify(tab->plain->snapshot().at("text")==tab->doc.base.body,"Incorrect initial text");
    SendMessageW(editor,EM_SETSEL,2,6);
    frame->invoke({"bold"});
    verify(tab->plain->snapshot().at("text").get<std::string>().starts_with("# **原生编辑**"),"Native Markdown bold");
    frame->invoke({"undo"});
    verify(tab->plain->snapshot().at("text")==tab->doc.base.body,"Native undo");
    SendMessageW(editor,EM_SETSEL,2,2);
    frame->invoke({"heading",3});
    verify(tab->plain->snapshot().at("text").get<std::string>().starts_with("### 原生编辑"),"Native heading");
    frame->invoke({"heading",1});
    verify(tab->plain->snapshot().at("text")==tab->doc.base.body,"Restore heading");
    SendMessageW(editor,EM_SETSEL,8,11);
    frame->invoke({"task"});
    frame->invoke({"toggleTask"});
    verify(tab->plain->snapshot().at("text").get<std::string>().find("- [x] 第一段")!=std::string::npos,"Native task");
    frame->invoke({"task"});
    verify(tab->plain->snapshot().at("text")==tab->doc.base.body,"Undo task markup");
    SendMessageW(editor,EM_SETSEL,(WPARAM)-1,-1);
    SendMessageW(editor,EM_REPLACESEL,TRUE,(LPARAM)L"。🌷");
    verify(tab->doc.dirty,"Native EN_CHANGE");
    frame->invoke({"zoomIn"});
    frame->invoke({"wrap"});
    frame->invoke({"save"});
    verify(!tab->doc.dirty && readFile(file)==original+"。🌷","Native save and mixed endings");
    const auto before=tab->plain->snapshot();
    frame->invoke({"mode","split"});
    auto reader=tab->plain->reader;
    auto visible=[](HWND handle){return (GetWindowLongW(handle,GWL_STYLE)&WS_VISIBLE)!=0;};
    auto content=[&] {
        std::wstring text(GetWindowTextLengthW(reader)+2,0);
        text.resize(GetWindowTextW(reader,text.data(),(int)text.size()));
        return utf8(text);
    };
    verify(visible(reader) && visible(editor) && tab->mode=="split","Missing native split view");
    verify((GetWindowLongW(reader,GWL_STYLE)&ES_READONLY)!=0,"Native reader must be read-only");
    verify(content().starts_with("原生编辑") && content().find("。🌷")!=std::string::npos,"Incorrect RTF text: "+content());
    frame->invoke({"togglePreview"});
    verify(visible(reader) && !visible(editor) && tab->mode=="preview","Native reading mode");
    frame->invoke({"bold"});
    verify(before==tab->plain->snapshot() && !tab->doc.dirty,"Reading must not edit source");
    frame->invoke({"mode","split"});
    app->store.prefs["autoSave"]=true;
    SendMessageW(editor,EM_SETSEL,(WPARAM)-1,-1);
    SendMessageW(editor,EM_REPLACESEL,TRUE,(LPARAM)L"\r\r## 后台保存\r\r**加粗** 与 \x60" L"代码\x60");
    SendMessageW(editor,WM_TIMER,PreviewTimer,0);
    verify(content().find("后台保存")!=std::string::npos && content().find("**")==std::string::npos,"Refresh preview: "+content());
    auto other=frame->add(Document::untitled(),dir);
    verify(frame->tabs.size()==2 && !other->view && other->plain,"Native new tab");
    SendMessageW(editor,WM_TIMER,DraftTimer,0);
    verify(app->store.draft(tab->doc.key).at("text")==tab->plain->snapshot().at("text"),"Draft from background editor");
    SendMessageW(editor,WM_TIMER,SaveTimer,0);
    verify(!tab->doc.dirty && readFile(file).find("## 后台保存")!=std::string::npos,"Background tab auto save");
    verify(!other->doc.dirty && other->plain->snapshot().at("text")=="","Active tab must be unaffected");
    frame->invoke({"previous"});
    verify(frame->active==tab && tab->plain->snapshot().at("text")==tab->doc.base.body,"Native tab state");
    frame->invoke({"toggleSource"});
    verify(tab->mode=="source" && visible(editor) && !visible(reader),"Return to source");
    frame->invoke({"zoomReset"});
    frame->invoke({"wrap"});
    frame->invoke({"manual"});
    frame->invoke({"mode","split"});
    verify(frame->active->plain && frame->active->doc.base.body.starts_with("# Markdown Studio Native"),"Native help");
    frame->close(tab);
    frame->close(other);
    verify(frame->tabs.size()==1 && frame->active->plain->wraps(),"Restore UI defaults");
    frame->invoke({"nativeTemplate",1});
    verify(frame->tabs.size()==2 && frame->active->plain && frame->active->doc.dirty,"Standalone template tab");
    verify(frame->active->doc.base.body.find("实验目的")!=std::string::npos,"Standalone template contents");
    atomicWrite(dir/"answer.txt","1");
    frame->close(frame->active);
    verify(frame->tabs.size()==1,"Return after discarding template");
    captureFrame(frame,dir/"native.bmp",true);
    frame->close();
    verify(!frame->hwnd,"Native clean exit");
    atomicWrite(dir/"native.done","ok");
}

// Render the production toolbar into a test bitmap at the actual monitor DPI.
// The matching editor pixels come from the same tab's WebView2 screenshot.
namespace {
void captureFrame(const FramePtr& f,const Path& file,bool full) {
    int width=f->area().right, height=full?f->area().bottom:f->barHeight();
    BITMAPINFO info{};
    info.bmiHeader={sizeof(BITMAPINFOHEADER),width,-height,1,32,BI_RGB};
    void* bits=nullptr;
    auto dc=CreateCompatibleDC(nullptr);
    auto bitmap=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
    auto old=SelectObject(dc,bitmap);
    Finally release{[&]{SelectObject(dc,old);DeleteObject(bitmap);DeleteDC(dc);}};
    verify(bits!=nullptr,"Unable to render native frame");
    RECT bounds{0,0,width,height};
    FillRect(dc,&bounds,(HBRUSH)(COLOR_BTNFACE+1));
    f->drawHeader(dc);
    if (full) for (auto child=GetWindow(f->hwnd,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT)) {
        if (!(GetWindowLongW(child,GWL_STYLE)&WS_VISIBLE)) continue;
        RECT childRect{};GetWindowRect(child,&childRect);
        MapWindowPoints(nullptr,f->hwnd,(POINT*)&childRect,2);
        int state=SaveDC(dc);
        IntersectClipRect(dc,childRect.left,childRect.top,childRect.right,childRect.bottom);
        SetViewportOrgEx(dc,childRect.left,childRect.top,nullptr);
        SendMessageW(child,WM_PRINT,(WPARAM)dc,PRF_CLIENT|PRF_ERASEBKGND|PRF_NONCLIENT);
        RestoreDC(dc,state);
    }
    GdiFlush();
    BITMAPFILEHEADER header{};
    header.bfType=0x4D42;
    header.bfOffBits=sizeof(header)+sizeof(BITMAPINFOHEADER);
    header.bfSize=header.bfOffBits+width*height*4;
    Bytes data((const char*)&header,sizeof(header));
    data.append((const char*)&info.bmiHeader,sizeof(BITMAPINFOHEADER));
    data.append((const char*)bits,(size_t)width*height*4);
    atomicWrite(file,data);
}
}
void captureHeader(const Path& file) {captureFrame(app->current(),file,false);}
} // namespace studio
