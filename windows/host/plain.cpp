#include "studio.h"
#include <richedit.h>
#include <shellapi.h>

namespace studio {
namespace {
LRESULT CALLBACK editProc(HWND hwnd, UINT msg, WPARAM w, LPARAM l, UINT_PTR, DWORD_PTR context) {
    auto frame=reinterpret_cast<Frame*>(context);
    auto tab=frame->active;
    // Deferred saves belong to the edited control, even after a tab switch.
    const bool timer=msg==WM_TIMER && (w==DraftTimer || w==SaveTimer || w==PreviewTimer);
    if (timer || msg==WM_KILLFOCUS) {
        for (auto& item:frame->tabs) if (item->plain && item->plain->editor==hwnd) {tab=item;break;}
    }
    if (!tab || tab->dead || !tab->plain || (tab->plain->editor!=hwnd && tab->plain->reader!=hwnd))
        return DefSubclassProc(hwnd,msg,w,l);
    auto editor=tab->plain;
    try {
        if (timer) {editor->tick(w);return 0;}
        if (msg==WM_CONTEXTMENU) {
            POINT point{}; GetCursorPos(&point);
            CHARRANGE range{};
            SendMessageW(hwnd,EM_EXGETSEL,0,(LPARAM)&range);
            frame->popup("context",point,-1,Json{{"editable",hwnd==editor->editor},{"selected",range.cpMin!=range.cpMax}});
            return 0;
        }
        if (msg==WM_DROPFILES) return SendMessageW(frame->hwnd,msg,w,l);
        if (msg==WM_KEYUP || msg==WM_LBUTTONUP) editor->status();
        if (msg==WM_KILLFOCUS && hwnd==editor->editor && tab->doc.dirty) editor->tick(DraftTimer);
        if (msg==WM_MOUSEWHEEL || msg==WM_VSCROLL || msg==WM_KEYUP) {
            auto result=DefSubclassProc(hwnd,msg,w,l);
            editor->syncScroll(hwnd);
            return result;
        }
    } catch (const std::exception& e) {tab->notice(reason(e));}
    return DefSubclassProc(hwnd,msg,w,l);
}
void copies(const TabPtr& tab, bool history) {
    auto entries=history?app->store.versions(tab->doc.file):app->store.drafts(app->active());
    if (entries.empty()) {tab->notice(history?"暂无历史版本。":"暂无可恢复的草稿。");return;}
    HMENU popup=CreatePopupMenu();
    Finally destroy{[&]{DestroyMenu(popup);}};
    for (size_t i=0;i<entries.size();++i) {
        auto& item=entries[i];
        auto sec=(time_t)(item.at("date").get<int64_t>()/1000);
        tm local{};localtime_s(&local,&sec);
        wchar_t display[40]{};
        wcsftime(display,40,L"%Y-%m-%d  %H:%M:%S",&local);
        auto label=std::wstring(display)+L"    "+wide(item.value("name",tab->doc.name()));
        AppendMenuW(popup,MF_STRING,i+1,label.c_str());
    }
    POINT point{30,80}; ClientToScreen(tab->owner(),&point);
    auto pick=TrackPopupMenu(popup,TPM_RETURNCMD|TPM_NONOTIFY,point.x,point.y,0,tab->owner(),nullptr);
    if (pick>0) tab->request(history?"readVersion":"restore",entries[pick-1].at("id"));
}
} // namespace
void PlainEditor::create() {
    static HMODULE rich=LoadLibraryExW(L"Msftedit.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!rich) fail("无法载入 Windows RichEdit");
    auto owner=tab.lock();
    auto frame=owner->parent.lock();
    owner->mode="source";owner->side=false;
    editor=CreateWindowExW(0,MSFTEDIT_CLASS,L"",WS_CHILD|WS_TABSTOP|ES_MULTILINE|ES_NOHIDESEL|ES_AUTOVSCROLL|
                           ES_WANTRETURN|WS_VSCROLL,0,0,0,0,owner->owner(),nullptr,GetModuleHandleW(nullptr),nullptr);
    if (!editor) fail("无法创建纯文本编辑器");
    SendMessageW(editor,EM_SETTEXTMODE,TM_PLAINTEXT|TM_MULTILEVELUNDO,0);
    SendMessageW(editor,EM_EXLIMITTEXT,0,256*MiB);
    SendMessageW(editor,EM_SETEVENTMASK,0,ENM_CHANGE);
    SendMessageW(editor,EM_SETUNDOLIMIT,256,0);
    SendMessageW(editor,EM_SETLANGOPTIONS,0,IMF_AUTOFONT|IMF_DUALFONT);
    SendMessageW(editor,EM_SETOPTIONS,ECOOP_OR,ECO_AUTOWORDSELECTION);
    SetWindowSubclass(editor,editProc,1,(DWORD_PTR)frame.get());
    DragAcceptFiles(editor,TRUE);
    reader=CreateWindowExW(0,MSFTEDIT_CLASS,L"",WS_CHILD|WS_TABSTOP|ES_MULTILINE|ES_READONLY|ES_NOHIDESEL|
                           ES_AUTOVSCROLL|WS_VSCROLL,0,0,0,0,owner->owner(),nullptr,GetModuleHandleW(nullptr),nullptr);
    if (!reader) fail("无法创建 Windows 阅读视图");
    SendMessageW(reader,EM_EXLIMITTEXT,0,128*MiB);
    SendMessageW(reader,EM_SETUNDOLIMIT,0,0);
    SendMessageW(reader,EM_AUTOURLDETECT,FALSE,0);
    SetWindowSubclass(reader,editProc,1,(DWORD_PTR)frame.get());
    DragAcceptFiles(reader,TRUE);
    footer=CreateWindowExW(0,STATUSCLASSNAMEW,nullptr,WS_CHILD|SBARS_SIZEGRIP,0,0,0,0,owner->owner(),
                           nullptr,GetModuleHandleW(nullptr),nullptr);
    size=std::clamp(app->store.prefs.value("nativeSize",16),10,48);
    wrap=app->store.prefs.value("nativeWrap",true);
    theme();load();
    if (!owner->doc.base.body.empty() && owner->doc.base.body.size()<=8*MiB)
        showMode(app->store.prefs.value("nativeMode","split"));
}
PlainEditor::~PlainEditor() {
    if (findWindow && IsWindow(findWindow)) DestroyWindow(findWindow);
    if (editor && IsWindow(editor)) {
        RemoveWindowSubclass(editor,editProc,1);
        DestroyWindow(editor);
    }
    if (reader && IsWindow(reader)) {
        RemoveWindowSubclass(reader,editProc,1);
        DestroyWindow(reader);
    }
    if (footer && IsWindow(footer)) DestroyWindow(footer);
    if (font) DeleteObject(font);
    if (statusFont) DeleteObject(statusFont);
}
void PlainEditor::load() {
    auto t=tab.lock();
    if (!t) return;
    setting=true;
    Finally reset{[&]{setting=false;}};
    auto source=wide(t->doc.base.body);
    if (source.size()>8*MiB) t->mode="source";
    std::replace(source.begin(),source.end(),L'\n',L'\r');
    if (!SetWindowTextW(editor,source.c_str())) fail("无法载入纯文本");
    PARAFORMAT2 para{};
    para.cbSize=sizeof(para);para.dwMask=PFM_LINESPACING;para.bLineSpacingRule=5;para.dyLineSpacing=25;
    SendMessageW(editor,EM_SETSEL,0,-1);
    SendMessageW(editor,EM_SETPARAFORMAT,0,(LPARAM)&para);
    SendMessageW(editor,EM_SETSEL,0,0);
    SendMessageW(editor,EM_EMPTYUNDOBUFFER,0,0);
    SendMessageW(editor,EM_SETMODIFY,FALSE,0);
    SendMessageW(editor,EM_SETTARGETDEVICE,0,wrap?0:1);
    stale=true;
    chapters.clear();
    if (t->startLine>0) {
        auto anchor=SendMessageW(editor,EM_LINEINDEX,t->startLine-1,0);
        if (anchor>=0) {SendMessageW(editor,EM_SETSEL,anchor,anchor);SendMessageW(editor,EM_SCROLLCARET,0,0);}
    }
    position();
    focus();
    if (t->doc.recovery) t->saveDraft(t->doc.base.body);
}
void PlainEditor::position() {
    auto t=tab.lock();
    if (!t || !editor) return;
    if (!t->active()) {
        ShowWindow(editor,SW_HIDE); ShowWindow(footer,SW_HIDE);ShowWindow(reader,SW_HIDE);
        if (findWindow) ShowWindow(findWindow,SW_HIDE);
        return;
    }
    auto frame=t->parent.lock();
    auto r=frame->area();
    int foot=frame->units(30);
    SendMessageW(footer,SB_SETMINHEIGHT,foot,0);
    SendMessageW(footer,WM_SIZE,0,0);
    RECT statusRect{};GetWindowRect(footer,&statusRect);
    foot=statusRect.bottom-statusRect.top;
    int width=r.right-r.left, height=std::max<int>(1,r.bottom-r.top-foot);
    if (width<10 || height<10) return;
    const bool split=t->mode=="split";
    auto pane=[&](HWND handle,int left,int right,bool visible) {
        if (!visible) {ShowWindow(handle,SW_HIDE);return;}
        MoveWindow(handle,left,r.top,right-left,height,TRUE);
        RECT inset{};GetClientRect(handle,&inset);
        auto gutter=frame->units(split?20:28);
        if (handle==reader && !split) gutter=std::max<int>(gutter,(inset.right-frame->units(800))/2);
        InflateRect(&inset,-gutter,-frame->units(17));
        SendMessageW(handle,EM_SETRECT,0,(LPARAM)&inset);
        ShowWindow(handle,SW_SHOWNA);
        if (handle==reader) {
            int w=MulDiv(inset.right-inset.left,96,frame->dpi);
            if (w!=previewWidth) {
                previewWidth=w;
                SetTimer(editor,PreviewTimer,150,nullptr);
            }
        }
    };
    pane(editor,0,split?width/2:width,t->mode!="preview");
    pane(reader,split?width/2+frame->units(1):0,width,t->mode!="source");
    if (stale && t->mode!="source") updatePreview();
    ShowWindow(footer,SW_SHOWNA);
    if (findWindow) ShowWindow(findWindow,SW_SHOWNA);
    status();
}
void PlainEditor::applyFont() {
    auto t=tab.lock();
    auto frame=t->parent.lock();
    auto make=[&](const wchar_t* name,int pixels){
        return CreateFontW(-frame->units(pixels),0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,
                           CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,DEFAULT_PITCH,name);
    };
    auto next=make(L"Consolas",size);
    auto label=make(L"Microsoft YaHei UI",12);
    SendMessageW(editor,WM_SETFONT,(WPARAM)next,TRUE);
    SendMessageW(footer,WM_SETFONT,(WPARAM)label,TRUE);
    if (font) DeleteObject(font);
    if (statusFont) DeleteObject(statusFont);
    font=next;statusFont=label;
}
void PlainEditor::theme() {
    if (!editor) return;
    auto name=app->theme();
    COLORREF bg=name=="blue"?RGB(31,41,54):name=="paper"?RGB(251,248,240):name=="dark"?RGB(36,38,41):RGB(255,255,255);
    setting=true;
    applyFont();
    SendMessageW(editor,EM_SETBKGNDCOLOR,0,bg);
    SendMessageW(reader,EM_SETBKGNDCOLOR,0,bg);
    stale=true;
    CHARFORMAT2W fmt{};
    fmt.cbSize=sizeof(fmt);fmt.dwMask=CFM_COLOR;
    fmt.crTextColor=isDark(name)?RGB(224,227,232):RGB(33,39,45);
    SendMessageW(editor,EM_SETCHARFORMAT,SCF_ALL,(LPARAM)&fmt);
    setting=false;
    position();
}
void PlainEditor::focus() {
    if (auto t=tab.lock(); editor && t && t->active()) SetFocus(t->mode=="preview"?reader:editor);
}
std::string PlainEditor::text() const {
    GETTEXTLENGTHEX length{GTL_NUMCHARS|GTL_PRECISE,1200};
    auto n=SendMessageW(editor,EM_GETTEXTLENGTHEX,(WPARAM)&length,0);
    if (n<0) throw Error("无法读取当前文稿。");
    std::wstring value(n+1,L'\0');
    GETTEXTEX get{(DWORD)(value.size()*sizeof(wchar_t)),GT_DEFAULT,1200,nullptr,nullptr};
    auto count=SendMessageW(editor,EM_GETTEXTEX,(WPARAM)&get,(LPARAM)value.data());
    if (count<0 || count<n) throw Error("未能完整读取文稿，已停止保存。");
    value.resize(count);
    std::replace(value.begin(),value.end(),L'\r',L'\n');
    return utf8(value);
}
Json PlainEditor::snapshot() const {
    return Json{{"id",tab.lock()->doc.key},{"text",text()},{"images",Json::array()}};
}
void PlainEditor::changed() {
    auto t=tab.lock();
    if (setting || !t) return;
    if (!t->doc.dirty) t->dirty(true);
    stale=true;
    if (t->mode=="split") SetTimer(editor,PreviewTimer,220,nullptr);
    SetTimer(editor,DraftTimer,450,nullptr);
    if (!t->doc.file.empty() && app->store.prefs.value("autoSave",false))
        SetTimer(editor,SaveTimer,1300,nullptr);
    status();
}
void PlainEditor::tick(UINT_PTR timer) {
    auto t=tab.lock();
    if (!editor || (timer!=DraftTimer && timer!=SaveTimer && timer!=PreviewTimer)) return;
    KillTimer(editor,timer);
    if (timer==PreviewTimer) {
        if (t && t->active() && t->mode!="source") updatePreview();
        return;
    }
    if (!t || !t->doc.dirty || t->busy) return;
    if (timer==SaveTimer && (!app->store.prefs.value("autoSave",false) || t->doc.file.empty())) return;
    auto current=text();
    if (!t->doc.recovery && t->doc.base.body==current) {t->dirty(false);status();return;}
    if (timer==DraftTimer) t->saveDraft(current);
    else {
        auto data=snapshot(); data["automatic"]=true;
        if (t->save(data).value("conflict",false)) t->notice("磁盘文件已更改，自动保存已暂停。请按 Ctrl+S 选择保存方式。");
    }
}
void PlainEditor::status() {
    auto t=tab.lock();
    if (!t || !footer) return;
    CHARRANGE range{}; SendMessageW(editor,EM_EXGETSEL,0,(LPARAM)&range);
    auto line=SendMessageW(editor,EM_EXLINEFROMCHAR,0,range.cpMax);
    auto start=SendMessageW(editor,EM_LINEINDEX,line,0);
    auto label=L"   "s+(t->mode=="split"?L"分栏":t->mode=="preview"?L"阅读":L"源码")+L"    ·    第 "+std::to_wstring(line+1)+L" 行，第 "+std::to_wstring(range.cpMax-start+1)+
               L" 列       "+wide(t->doc.base.label())+L"    "+wide(t->doc.base.lineLabel())+
               (wrap?L"       自动换行":L"")+(t->doc.dirty?L"       未保存":L"");
    SendMessageW(footer,SB_SETTEXTW,0,(LPARAM)label.c_str());
}
void PlainEditor::replace(std::wstring_view value) {
    std::wstring str(value);
    std::replace(str.begin(),str.end(),L'\n',L'\r');
    SendMessageW(editor,EM_REPLACESEL,TRUE,(LPARAM)str.c_str());
}
void PlainEditor::findDialog(bool doReplace) {
    if (doReplace && tab.lock()->mode=="preview") showMode("source");
    if (findWindow && doReplace && !find.lpstrReplaceWith) {DestroyWindow(findWindow);findWindow=nullptr;}
    if (findWindow) {SetForegroundWindow(findWindow);return;}
    find.lStructSize=sizeof(find);
    find.hwndOwner=tab.lock()->owner();
    find.lpstrFindWhat=query.data();find.wFindWhatLen=(WORD)query.size();
    find.lpstrReplaceWith=doReplace?replacement.data():nullptr;find.wReplaceWithLen=(WORD)replacement.size();
    find.Flags=FR_DOWN;
    findWindow=doReplace?ReplaceTextW(&find):FindTextW(&find);
}
void PlainEditor::findNext(bool backwards) {
    if (!query[0]) {findDialog(false);return;}
    auto pane=tab.lock()->mode=="preview"?reader:editor;
    CHARRANGE range{};SendMessageW(pane,EM_EXGETSEL,0,(LPARAM)&range);
    auto length=GetWindowTextLengthW(pane);
    DWORD flags=(find.Flags&(FR_MATCHCASE|FR_WHOLEWORD)) | (backwards?0:FR_DOWN);
    FINDTEXTEXW pattern{{backwards?range.cpMin:range.cpMax,backwards?0:-1},query.data(),{}};
    if (SendMessageW(pane,EM_FINDTEXTEXW,flags,(LPARAM)&pattern)<0) {
        pattern.chrg.cpMin=backwards?length:0;
        if (SendMessageW(pane,EM_FINDTEXTEXW,flags,(LPARAM)&pattern)<0) {MessageBeep(MB_ICONASTERISK);return;}
    }
    SendMessageW(pane,EM_EXSETSEL,0,(LPARAM)&pattern.chrgText);
    SendMessageW(pane,EM_SCROLLCARET,0,0);
    syncScroll(pane);
    status();
}
void PlainEditor::findEvent(LPARAM event) {
    auto data=reinterpret_cast<FINDREPLACEW*>(event);
    if (data!=&find) return;
    if (find.Flags&FR_DIALOGTERM) {findWindow=nullptr;return;}
    if (find.Flags&FR_REPLACEALL) {
        DWORD flags=FR_DOWN|(find.Flags&(FR_WHOLEWORD|FR_MATCHCASE));
        FINDTEXTEXW pattern{{0,-1},query.data(),{}};
        while (query[0] && SendMessageW(editor,EM_FINDTEXTEXW,flags,(LPARAM)&pattern)>=0) {
            SendMessageW(editor,EM_EXSETSEL,0,(LPARAM)&pattern.chrgText);
            replace(replacement.data());
            pattern.chrg.cpMin=pattern.chrgText.cpMin+(LONG)wcslen(replacement.data());
        }
        return;
    }
    if (find.Flags&FR_REPLACE) {
        CHARRANGE range{};
        SendMessageW(editor,EM_EXGETSEL,0,(LPARAM)&range);
        if (range.cpMax-range.cpMin==(LONG)wcslen(query.data())) {
            std::wstring selected(range.cpMax-range.cpMin+1,0);
            SendMessageW(editor,EM_GETSELTEXT,0,(LPARAM)selected.data());
            if (CompareStringOrdinal(selected.c_str(),-1,query.data(),-1,!(find.Flags&FR_MATCHCASE))==CSTR_EQUAL) replace(replacement.data());
        }
    }
    findNext(!(find.Flags&FR_DOWN));
}
bool PlainEditor::isDialog(MSG& message) const { return findWindow && IsDialogMessageW(findWindow,&message); }
void Frame::searchEvent(LPARAM param) {
    for (auto& t:tabs) if (t->plain) t->plain->findEvent(param);
}
void PlainEditor::command(const Command& cmd) {
    auto t=tab.lock();
    if (!t || !editor) return;
    auto& key=cmd.name;
    if (key=="mode" || key=="toggleSource" || key=="togglePreview") {
        auto next=key=="mode"?cmd.value.get<std::string>():key=="toggleSource"?"source":t->mode=="preview"?"source":"preview";
        showMode(next);
        app->preferences(*t,Json{{"nativeMode",t->mode}});
        return;
    }
    if (key=="outline" || key=="chapters") {headingMenu();return;}
    if (key=="nativeAutoSave") {
        const auto enable=!app->store.prefs.value("autoSave",false);
        app->preferences(*t,Json{{"autoSave",enable}});
        if (enable && t->doc.dirty && !t->doc.file.empty()) SetTimer(editor,SaveTimer,1300,nullptr);
        return;
    }
    auto pane=t->mode=="preview" || (t->mode=="split" && GetFocus()==reader)?reader:editor;
    if (key=="copy") { SendMessageW(pane,WM_COPY,0,0);return; }
    if (key=="selectAll") { SendMessageW(pane,EM_SETSEL,0,-1);return; }
    if (key=="insertImages" && t->mode=="preview") showMode("source");
    if (t->mode=="preview" && (key=="undo" || key=="redo" || key=="cut" || key=="paste" || key=="pastePlain")) return;
    if (key=="saved") {
        KillTimer(editor,DraftTimer); KillTimer(editor,SaveTimer);
        SendMessageW(editor,EM_SETMODIFY,FALSE,0);status();
    }
    else if (key=="save" || key=="saveAs" || key=="saveUtf8") {
        auto data=snapshot();
        data["saveAs"]=key!="save"; data["asUtf8"]=key=="saveUtf8";
        t->save(data);
    } else if (key=="reloadFile") t->request("reload",nullptr);
    else if (key=="undo") SendMessageW(editor,EM_UNDO,0,0);
    else if (key=="redo") SendMessageW(editor,EM_REDO,0,0);
    else if (key=="cut") SendMessageW(editor,WM_CUT,0,0);
    else if (key=="paste" || key=="pastePlain") SendMessageW(editor,EM_PASTESPECIAL,CF_UNICODETEXT,0);
    else if (key=="find" || key=="replace") findDialog(key=="replace");
    else if (key=="nextMatch" || key=="prevMatch") findNext(key=="prevMatch");
    else if (key=="wrap") {
        wrap=!wrap;SendMessageW(editor,EM_SETTARGETDEVICE,0,wrap?0:1);status();
        app->preferences(*t,Json{{"nativeWrap",wrap}});
    } else if (key=="theme") app->preferences(*t,Json{{"theme",cmd.value}});
    else if (key=="zoomIn" || key=="zoomOut" || key=="zoomReset") {
        size=key=="zoomReset"?16:std::clamp(size+(key=="zoomIn"?1:-1),10,48);
        theme();app->preferences(*t,Json{{"nativeSize",size}});
    } else if (key=="recover" || key=="versions") copies(t,key=="versions");
    else if (key=="insertImages") {
        for (auto& item:cmd.value.at("items")) replace(L"!["+wide(item.value("name",""))+L"]("+wide(item.value("link",""))+L")\r");
    } else formatSelection(cmd);
}
} // namespace studio
