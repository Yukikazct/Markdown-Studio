#include "studio.h"

namespace studio {
namespace {
struct Item {
    std::wstring label;
    std::string action, shortcut;
    Json param=nullptr;
    bool native=false;
    Item(const wchar_t* title=L"",std::string name={},std::string key={},Json value=nullptr,bool text=false)
        :label(title),action(std::move(name)),shortcut(std::move(key)),param(std::move(value)),native(text){}
};
// One table drives menu captions, checked values and accelerator routing.
using Group=std::vector<Item>;
const std::map<std::string,Group>& menus() {
    static const std::map<std::string,Group> groups={
        {"file",{
            {L"新建文稿","new","Ctrl+N",nullptr,true},{L"新建标签页","newTab","Ctrl+T",nullptr,true},
            {L"开始与作业模板","home","Ctrl+Alt+N"},{L"从作业模板新建",">templates","",nullptr,true},
            {L"粘贴 AI 回答或 Markdown…","importText","Ctrl+Alt+V"},
            {L"检查现有 Word 作业…","checkWord","Ctrl+Alt+W"},
            {L"新建窗口","newWindow","Ctrl+Shift+N",nullptr,true},{L"新建原生编辑窗口","nativeWindow"},
            {L"重新打开已关闭的文件","reopen","Ctrl+Shift+T",nullptr,true},{},
            {L"打开…","open","Ctrl+O",nullptr,true},{L"打开文件夹…","folder","Ctrl+Alt+Shift+O"},
            {L"快速打开…","quickOpen","Ctrl+Shift+O"},{L"最近打开",">recent","",nullptr,true},
            {L"指定编码打开",">encoded","",nullptr,true},{},
            {L"保存","save","Ctrl+S",nullptr,true},{L"另存为…","saveAs","Ctrl+Shift+S",nullptr,true},
            {L"自动保存已命名文稿","nativeAutoSave","",nullptr,true},
            {L"另存为 UTF-8 副本…","saveUtf8","",nullptr,true},{L"从磁盘重新载入","reloadFile","",nullptr,true},
            {L"与磁盘上的文件比较…","compareDisk"},
            {L"恢复草稿…","recover","",nullptr,true},{L"浏览历史版本…","versions","",nullptr,true},
            {L"在文件资源管理器中显示","reveal","Ctrl+Shift+R",nullptr,true},{},
            {L"排版与提交…","submitWork","Ctrl+Alt+E"},{L"导出",">exportMenu"},{L"打印…","print","Ctrl+P"},{L"偏好设置…","settings","Ctrl+,"},{},
            {L"关闭标签页","close","Ctrl+W",nullptr,true},{L"关闭窗口","closeWindow","Alt+F4",nullptr,true}
        }},
        {"encoded",{
            {L"UTF-8","openEncoded","","utf8",true},{L"GB18030 / GBK","openEncoded","","gb18030",true},
            {L"Big5","openEncoded","","big5",true},{L"UTF-16 LE","openEncoded","","utf16le",true},
            {L"UTF-16 BE","openEncoded","","utf16be",true}
        }},
        {"exportMenu",{
            {L"排版与提交…","submitWork","Ctrl+Alt+E"},{},
            {L"PDF…","export","Ctrl+Alt+P","pdf"},{L"HTML…","export","","html"},{L"图片 (PNG)…","export","","png"},
            {L"纯文本…","export","","txt"},{},{L"Word (.docx)…","export","","docx"},{L"EPUB…","export","","epub"},
            {L"OpenDocument (.odt)…","export","","odt"},{L"LaTeX (.tex)…","export","","tex"},
            {L"Word（使用 Pandoc）…","exportPandoc"}
        }},
        {"edit",{
            {L"撤销","undo","Ctrl+Z",nullptr,true},{L"重做","redo","Ctrl+Y",nullptr,true},{},
            {L"剪切","cut","Ctrl+X",nullptr,true},{L"复制","copy","Ctrl+C",nullptr,true},
            {L"粘贴","paste","Ctrl+V",nullptr,true},{L"粘贴为纯文本","pastePlain","Ctrl+Shift+V",nullptr,true},
            {L"复制为 Markdown","copyMarkdown","Ctrl+Shift+C"},{L"复制为 HTML","copyHtml","Ctrl+Alt+Shift+C"},
            {L"复制全文为 Markdown","copyAllMarkdown"},{L"复制全文为 HTML","copyAllHtml"},
            {L"全选","selectAll","Ctrl+A",nullptr,true},{},
            {L"查找…","find","Ctrl+F",nullptr,true},{L"替换…","replace","Ctrl+H",nullptr,true},
            {L"查找下一个","nextMatch","F3",nullptr,true},{L"查找上一个","prevMatch","Shift+F3",nullptr,true},
            {L"下一处模板提示","nextField","F4"},
            {L"在文件夹中查找…","folderSearch","Ctrl+Shift+F"},{L"跳转到行…","gotoLine","Ctrl+G"},{},
            {L"上移段落","upLine","Alt+Up"},{L"下移段落","downLine","Alt+Down"},{L"选中当前行","selectLine","Ctrl+L"},
            {L"选中词语","selectWord","Ctrl+D"},{L"选中当前格式","selectStyle","Ctrl+E"},{L"跳到所选内容","showCursor","Ctrl+J"},
            {L"删除词语","deleteWord","Ctrl+Shift+D"},{L"复制段落","duplicate","Ctrl+Alt+D"},{L"删除段落","deleteLine","Ctrl+Shift+K"}
        }},
        {"paragraph",{
            {L"一级标题","heading","Ctrl+1",1},{L"二级标题","heading","Ctrl+2",2},{L"三级标题","heading","Ctrl+3",3},
            {L"四级标题","heading","Ctrl+4",4},{L"五级标题","heading","Ctrl+5",5},{L"六级标题","heading","Ctrl+6",6},
            {L"正文","heading","Ctrl+0",0},{L"提升标题级别","headingUp","Ctrl+="},{L"降低标题级别","headingDown","Ctrl+-"},{},
            {L"表格…","table","Ctrl+Alt+T"},{L"代码块","codeBlock","Ctrl+Alt+C"},{L"公式块","mathBlock","Ctrl+Alt+B"},
            {L"引用","quote","Ctrl+Alt+Q"},{L"有序列表","ordered","Ctrl+Alt+O"},{L"无序列表","bullet","Ctrl+Alt+U"},
            {L"任务列表","task","Ctrl+Alt+X"},{L"切换任务状态","toggleTask","Ctrl+Enter"},
            {L"增加缩进","indent","Ctrl+]"},{L"减少缩进","outdent","Ctrl+["},{},
            {L"水平分隔线","rule"},{L"内容目录","toc"},{L"脚注","footnote"},{L"图表 (Mermaid)","mermaid"}
        }},
        {"format",{
            {L"粗体","bold","Ctrl+B",nullptr,true},{L"斜体","italic","Ctrl+I",nullptr,true},
            {L"下划线","underline","Ctrl+U",nullptr,true},{L"行内代码","inlineCode","Ctrl+Shift+\x60",nullptr,true},
            {L"行内公式","inlineMath","Ctrl+Shift+M",nullptr,true},{L"删除线","strike","Ctrl+Shift+X",nullptr,true},
            {L"高亮","mark","Ctrl+Shift+H",nullptr,true},{L"上标","sup"},{L"下标","sub"},{},
            {L"超链接…","link","Ctrl+K"},{L"图像…","image","Ctrl+Alt+I"},{L"清除格式","unformat","Ctrl+\\"}
        }},
        {"view",{
            {L"显示侧边栏","sidebar","Ctrl+Shift+L"},{L"大纲","outline","Ctrl+Alt+1",nullptr,true},{L"文件列表","fileList","Ctrl+Alt+2"},
            {L"文件树","files","Ctrl+Alt+3"},{},
            {L"写作模式","mode","","writing"},{L"源码模式","toggleSource","Ctrl+/",nullptr,true},
            {L"阅读模式","togglePreview","Ctrl+Shift+E",nullptr,true},{L"分栏模式","mode","Ctrl+Shift+P","split",true},
            {L"自动换行","wrap","Alt+Z",nullptr,true},{},
            {L"跳到章节…","chapters","Ctrl+Shift+J",nullptr,true},{L"上一节","prevSection","Ctrl+Alt+Left"},
            {L"下一节","nextSection","Ctrl+Alt+Right"},{L"切换章节书签","bookmark","Ctrl+Shift+B"},
            {L"折叠当前章节","foldSection","Ctrl+Alt+["},{L"展开全部章节","expandSections","Ctrl+Alt+]"},
            {L"专注模式","focusMode","F8"},{L"打字机模式","typewriter","F9"},{},
            {L"上一个标签页","previous","Ctrl+Shift+Tab",nullptr,true},{L"下一个标签页","next","Ctrl+Tab",nullptr,true},
            {L"全部标签页",">tabs","",nullptr,true},{},
            {L"实际大小","zoomReset","Ctrl+Alt+0",nullptr,true},{L"放大","zoomIn","Ctrl+Shift+=",nullptr,true},
            {L"缩小","zoomOut","Ctrl+Shift+-",nullptr,true},{L"全屏","fullscreen","F11",nullptr,true}
        }},
        {"theme",{
            {L"跟随系统","theme","","auto",true},{L"简白","theme","","light",true},{L"纸张","theme","","paper",true},
            {L"夜间","theme","","dark",true},{L"墨蓝","theme","","blue",true}
        }},
        {"help",{
            {L"作业排版示例 · 统计练习","courseExample","",nullptr,true},
            {L"Markdown 快速入门","manual","F1",nullptr,true},{L"图文示例 · 读懂正态分布","example","",nullptr,true},
            {L"快捷键","shortcuts"},{L"Markdown 语法参考","reference","",nullptr,true},{},
            {L"关于 Markdown Studio","about","",nullptr,true}
        }}
    };
    return groups;
}
std::string keyName(UINT key) {
    if ((key>='0' && key<='9') || (key>='A' && key<='Z')) return std::string(1,(char)key);
    if (key>=VK_F1 && key<=VK_F24) return "F"+std::to_string(key-VK_F1+1);
    static const std::map<UINT,std::string> other={
        {VK_TAB,"Tab"},{VK_RETURN,"Enter"},{VK_LEFT,"Left"},{VK_RIGHT,"Right"},{VK_UP,"Up"},{VK_DOWN,"Down"},
        {VK_OEM_COMMA,","},{VK_OEM_2,"/"},{VK_OEM_3,"\x60"},{VK_OEM_4,"["},{VK_OEM_5,"\\"},{VK_OEM_6,"]"},
        {VK_OEM_PLUS,"="},{VK_OEM_MINUS,"-"},{VK_DIVIDE,"/"},{VK_ADD,"="},{VK_SUBTRACT,"-"}
    };
    auto it=other.find(key);
    return it==other.end()?std::string{}:it->second;
}
bool normalEdit(std::string_view action) {
    return action=="copy" || action=="cut" || action=="paste" || action=="selectAll";
}
std::wstring menuText(std::wstring text) {
    for (size_t n=0;(n=text.find(L'&',n))!=text.npos;n+=2) text.insert(n,L"&");
    return text;
}
} // namespace

bool Frame::shortcut(UINT key, bool ctrl, bool shift, bool alt) {
    if (!active || closing || (ctrl && alt && GetKeyState(VK_RMENU)<0)) return false;
    if (key==VK_ESCAPE && fullscreen && !active->modal) {post([weak=weak_from_this()]{if (auto f=weak.lock()) f->toggleFullscreen();});return true;}
    if (active->modal && key!=VK_F4) return false;
    if (active->field && (key==VK_RETURN || key==VK_UP || key==VK_DOWN || key==VK_LEFT || key==VK_RIGHT ||
        (ctrl && (key=='A' || key=='Z' || key=='Y' || key=='V' || key=='X' || key=='C' || key=='B' || key=='I' || key=='U'))))
        return false;
    if (!ctrl && !alt && (key<VK_F1 || key>VK_F24)) return false;
    auto combination=(ctrl?"Ctrl+"s:"")+(alt?"Alt+":"")+(shift?"Shift+":"")+keyName(key);
    if (combination=="Ctrl+Shift+Z") combination="Ctrl+Y";
    if (combination=="Ctrl+Alt+F") combination="Ctrl+H";
    if (combination=="Ctrl+Alt+G") combination="Ctrl+G";
    if (combination=="Ctrl+Shift+G") combination="Shift+F3";
    if (combination=="Ctrl+F4") combination="Ctrl+W";
    if (combination=="Ctrl+P" && active->plain) return false;
    auto queue=[this](Command cmd) {
        post([weak=weak_from_this(),cmd]{if (auto f=weak.lock(); f && f->hwnd) f->invoke(cmd);});
        return true;
    };
    if (alt && !ctrl && !shift) {
        const static std::map<UINT,std::string> letters{{'F',"file"},{'E',"edit"},{'V',"view"},{'H',"help"},{'T',"theme"}};
        if (letters.contains(key)) return queue({"menu",letters.at(key)});
    }
    for (const auto& [name,group]:menus()) for (const auto& item:group) {
        if (item.shortcut!=combination || (active->plain && !item.native && !PlainEditor::supports(item.action)) ||
            (item.action=="wrap" && !active->plain)) continue;
        if (normalEdit(item.action)) return false; // Use native text service / editor copy and IME handling.
        return queue({item.action,item.param});
    }
    return false;
}
void Frame::popup(std::string name, POINT point, int index, Json info) {
    if (!active || closing) return;
    const bool native=!!active->plain;
    auto here=active;
    auto tab=index>=0?tabs.at(index):active;
    HMENU menu=CreatePopupMenu();
    Finally release{[&]{DestroyMenu(menu);}};
    std::vector<Command> commands;
    auto add=[&](HMENU group, const std::wstring& text, Command cmd, bool checked=false, bool enabled=true) {
        commands.push_back(std::move(cmd));
        UINT flags=MF_STRING|(checked?MF_CHECKED:0)|(enabled?0:MF_GRAYED);
        AppendMenuW(group,flags,commands.size(),text.c_str());
    };
    auto separator=[](HMENU group){AppendMenuW(group,MF_SEPARATOR,0,nullptr);};
    std::function<void(HMENU,const std::string&)> fill;
    fill=[&](HMENU target,const std::string& group) {
        if (group=="templates") {
            auto templates=Json::parse(resource(ResourceTemplates));
            for (size_t i=0;i<templates.size();++i)
                add(target,wide(templates[i].at("name").get<std::string>()),{"nativeTemplate",i});
        } else if (group=="recent") {
            for (auto& file:app->store.recent) add(target,menuText(file.native()),{"recent",pathString(file)});
            if (!app->store.recent.empty()) separator(target);
            add(target,L"清除最近记录",{"clearRecent"},false,!app->store.recent.empty());
        } else if (group=="tabs") {
            for (size_t n=0;n<tabs.size();++n)
                add(target,menuText(wide(tabs[n]->doc.name()))+(tabs[n]->doc.dirty?L"  •":L""),{"selectTab",n},active==tabs[n]);
        } else if (group=="tab") {
            add(target,L"新建标签页\tCtrl+T",{"newTab"});
            add(target,L"复制文件路径",{"copyPath",index},false,!tab->doc.file.empty());
            add(target,L"在文件资源管理器中显示",{"showPath",index},false,!tab->doc.file.empty());
            separator(target);
            add(target,L"关闭标签页\tCtrl+W",{"closeSpecific",index});
            add(target,L"重新打开已关闭的文件\tCtrl+Shift+T",{"reopen"},false,!app->closed.empty());
        } else if (group=="context") {
            bool editable=info.value("editable",false), selected=info.value("selected",false);
            if (editable) add(target,L"剪切\tCtrl+X",{"cut"},false,selected);
            add(target,L"复制\tCtrl+C",{"copy"},false,selected);
            if (editable) add(target,L"粘贴\tCtrl+V",{"paste"});
            if (!native && selected) {
                add(target,L"复制为 Markdown",{"copyMarkdown"});add(target,L"复制为 HTML",{"copyHtml"});
            }
            separator(target);
            add(target,L"全选\tCtrl+A",{"selectAll"});
            if (editable && !active->modal) {
                separator(target);
                add(target,L"粗体\tCtrl+B",{"bold"});add(target,L"斜体\tCtrl+I",{"italic"});
                add(target,L"行内代码",{"inlineCode"});add(target,L"高亮",{"mark"});
                add(target,L"超链接…",{"link"});add(target,L"图像…",{"image"});
                if (!native) add(target,L"表格…",{"table"});
            }
        } else if (menus().contains(group)) {
            bool pending=false;
            for (const auto& item:menus().at(group)) {
                if (item.action.empty()) {pending=GetMenuItemCount(target)>0;continue;}
                if (native && !item.native && !PlainEditor::supports(item.action)) continue;
                if (!native && (item.action=="wrap" || item.action=="nativeAutoSave" || item.action==">templates")) continue;
                if (pending) {separator(target);pending=false;}
                if (item.action.starts_with(">")) {
                    auto submenu=CreatePopupMenu();
                    fill(submenu,item.action.substr(1));
                    AppendMenuW(target,MF_POPUP,(UINT_PTR)submenu,item.label.c_str());
                    continue;
                }
                auto title=item.label;
                if (!item.shortcut.empty()) title+=L"\t"+wide(item.shortcut);
                auto& a=item.action;
                bool checked=(a=="mode" && item.param==active->mode) || (a=="toggleSource" && active->mode=="source") ||
                    (a=="wrap" && native && active->plain->wraps()) ||
                    (a=="nativeAutoSave" && app->store.prefs.value("autoSave",false)) ||
                    (a=="togglePreview" && active->mode=="preview") || (a=="sidebar" && active->side) ||
                    (a=="theme" && item.param==app->store.prefs.value("theme","auto")) || (a=="fullscreen" && fullscreen) ||
                    ((a=="typewriter" || a=="focusMode") && app->store.prefs.value(a,false));
                bool enabled=(a!="reopen" || !app->closed.empty()) &&
                    (!native || active->mode!="preview" || (!PlainEditor::supports(a) && a!="undo" && a!="redo" &&
                    a!="cut" && a!="paste" && a!="pastePlain")) &&
                    ((a!="reveal" && a!="reloadFile" && a!="versions" && a!="compareDisk") || !active->doc.file.empty());
                add(target,title,{a,item.param},checked,enabled);
            }
        }
    };
    fill(menu,name);
    SendMessageW(tooltip,TTM_POP,0,0);
    auto choice=TrackPopupMenuEx(menu,TPM_LEFTALIGN|TPM_RIGHTBUTTON|TPM_RETURNCMD|TPM_NONOTIFY,point.x,point.y,hwnd,nullptr);
    if (choice>0 && choice<=(int)commands.size() && active==here) invoke(commands[choice-1]);
    track(-1);
}
void Frame::invoke(Command cmd) {
    if (closing || !active || !hwnd) return;
    auto tab=active;
    auto& key=cmd.name;
    auto& value=cmd.value;
    try {
        if (key=="closeWindow") {close();return;}
        if (key=="close") {close(tab);return;}
        if (key=="closeSpecific") {close(tabs.at(value.get<size_t>()));return;}
        if (key=="fullscreen") {toggleFullscreen();return;}
        if (key=="menu") {
            POINT pt{units(10),barHeight()}; ClientToScreen(hwnd,&pt);
            popup(value.get<std::string>(),pt);return;
        }
        if (key=="copyPath" || key=="showPath") {
            const auto& file=tabs.at(value.get<size_t>())->doc.file;
            if (key=="copyPath") setClipboard(hwnd,utf8(file.native())); else showInFolder(file);
            return;
        }
        if (key=="next" || key=="previous" || key=="selectTab") {
            auto n=std::find(tabs.begin(),tabs.end(),tab)-tabs.begin();
            auto target=key=="selectTab"?value.get<size_t>():(n+tabs.size()+(key=="next"?1:-1))%tabs.size();
            select(tabs.at(target));return;
        }
        if (key=="recent") {app->open(shared_from_this(),pathOf(value));return;}
        if (key=="clearRecent") {tab->request(key,nullptr);return;}
        if (key=="reference") {openUrl(hwnd,"https://commonmark.org/help/");return;}
        if (key=="home" || key=="nativeTemplate" || key=="openEncoded" || key=="nativeWindow" || key=="newWindow" || key=="new" || key=="newTab" ||
            key=="open" || key=="reopen" || key=="folder" || key=="about" || key=="manual" || key=="example" || key=="courseExample" || key=="reveal") {
            tab->request(key,value);return;
        }
        if (tab->plain) {tab->plain->command(cmd);return;}
        if (normalEdit(key) && tab->view) {
            tab->focus();
            if (key=="paste") {
                // Some WebView2 runtimes reject execCommand('paste') outside a DOM
                // input event. Fall back to a user-initiated native text paste.
                auto handler=Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                    [weak=tab->weak_from_this(),id=tab->doc.key](HRESULT hr,LPCWSTR result) -> HRESULT {
                        if (SUCCEEDED(hr) && result && std::wstring_view(result)==L"true") return S_OK;
                        post([weak,id] {
                            auto target=weak.lock();
                            if (!target || !target->active() || target->dead || target->doc.key!=id) return;
                            auto text=getClipboard(target->owner());
                            if (!text.empty()) target->send("insertPlain",text);
                            else target->notice("请按 Ctrl+V 粘贴图像或其他剪贴板内容。");
                        });
                        return S_OK;
                    });
                check(tab->view->ExecuteScript(L"document.execCommand('paste')",handler.Get()));
                return;
            }
            tab->view->ExecuteScript((L"document.execCommand('"+wide(key)+L"')").c_str(),nullptr);
            return;
        }
        if (key=="pastePlain") {
            auto text=getClipboard(hwnd);
            if (!text.empty()) tab->send("insertPlain",text);
            return;
        }
        tab->send(key,value);
    } catch (const std::exception& e) {tab->notice(reason(e));}
}
} // namespace studio
