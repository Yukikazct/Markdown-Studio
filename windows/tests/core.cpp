#include "document.h"
#include "storage.h"
#include "library.h"
#include "images.h"
#include "preview.h"
#include <iostream>
#include <random>

using namespace studio;
static int checks=0;
#define VERIFY(condition) do { ++checks; if (!(condition)) throw Error("Check failed at line "+std::to_string(__LINE__)+": " #condition); } while(0)
template<class F> void rejects(F fn) {
    bool rejected=false;
    try { fn(); } catch (const std::exception&) { rejected=true; }
    VERIFY(rejected);
}

void encodings(const Path& dir) {
    const auto file=dir/L"第一份 笔记.md";
    std::string raw="標題  \r\n\r\n第一行\n第二行\r第三行\r\n";
    const Bytes utf16le="\xff\xfe\x2d\x4e";
    const Bytes utf16be="\xfe\xff\x4e\x2d";
    VERIFY(decode(utf16le).body=="中" && decode(utf16be).body=="中");
    VERIFY(decode("\xd6\xd0").body=="中");
    VERIFY(decode("\xa4\xa4","big5").body=="中");
    for (std::string kind:{"utf8","utf16le","utf16be","gb18030","big5"}) {
        auto base=decode(raw);
        base.encoding=kind;
        if (kind=="utf8") base.bom="\xef\xbb\xbf";
        if (kind=="utf16le") base.bom="\xff\xfe";
        if (kind=="utf16be") base.bom="\xfe\xff";
        auto bytes=base.encode(base.body);
        atomicWrite(file,bytes);
        auto doc=Document::open(file,kind=="big5"?kind:"");
        VERIFY(doc.base.body==base.body && doc.base.encoding==kind);
        VERIFY(doc.base.bom==base.bom && doc.base.lineLabel()=="混合");
        auto before=fs::last_write_time(file);
        doc.save(doc.key,doc.base.body,file);
        VERIFY(readFile(file)==bytes && fs::last_write_time(file)==before);
        std::string updated="標題  \n\n修改\n第二行\n第三行\n";
        doc.save(doc.key,updated,file);
        VERIFY(doc.base.body==updated && doc.base.mixed==base.mixed);
        auto detached=doc;
        auto dest=dir/L"另存-UTF8.md";
        detached.save(detached.key,updated+" 📝",dest,false,true);
        VERIFY(readFile(dest)=="標題  \r\n\r\n修改\n第二行\r第三行\r\n 📝");
        VERIFY(!doc.changedOnDisk());
    }
    rejects([]{decode("x\0y"sv);});
    rejects([]{decode("abc","bad");});
    rejects([]{decode("\xff\xfe\x01"sv);});
    rejects([]{decode("a","big5").encode("🌸");});
    VERIFY(decode("first\r\nsecond\nthird\r").encode("inserted\nfirst\nsecond\nthird\n")=="inserted\r\nfirst\r\nsecond\nthird\r");
    VERIFY(decode("A\r\nB\nC\rD").encode("A\nC\nD")=="A\r\nC\rD");
    VERIFY(decode("abc\n").encode("def\n")=="def\n");
    VERIFY(Document::untitled("a\nb").bytes=="a\r\nb");
    std::mt19937 rng(17);
    for (int i=0;i<300;++i) {
        std::string original, edit;
        for (int n=0;n<26;++n) {
            auto line=std::to_string(n);
            original+=line + (rng()%2?"\n":"\r\n");
            if (rng()%3) edit+=line+"\n";
            if (rng()%3==1) edit+="insert\n";
        }
        if (i%2) edit+="end";
        VERIFY(decode(decode(original).encode(edit)).body==edit);
    }
}

void protections(const Path& dir) {
    auto file=dir/L"中文.md",second=dir/L"副本.md";
    atomicWrite(file,"初稿");
    Document doc=Document::open(file);
    rejects([&]{doc.save("wrong","修改",file);});
    rejects([&]{doc.save(doc.key,"修改",{});});
    atomicWrite(file,"外部修改");
    VERIFY(doc.changedOnDisk());
    rejects([&]{doc.save(doc.key,"内部修改",file);});
    VERIFY(readFile(file)=="外部修改");
    doc.save(doc.key,"内部修改",second);
    VERIFY(readFile(file)=="外部修改" && readFile(second)=="内部修改");
    fs::remove(second);
    rejects([&]{doc.save(doc.key,"再修改",second);});
    VERIFY(!fs::exists(second));
    rejects([&]{atomicWrite(file,"替换",false);});
    rejects([&]{atomicWrite(file,"替换",true,[]{throw Error("simulated failure");});});
    VERIFY(readFile(file)=="外部修改");
    SetFileAttributesW(file.c_str(),FILE_ATTRIBUTE_READONLY);
    rejects([&]{atomicWrite(file,"替换");});
    SetFileAttributesW(file.c_str(),FILE_ATTRIBUTE_NORMAL);
    VERIFY(readFile(file)=="外部修改");
    for (auto& entry:fs::directory_iterator(dir)) VERIFY(entry.path().extension()!=L".tmp");
    VERIFY(safeFilename("x/y?")=="x-y-");
    VERIFY(safeFilename("con")=="_con");
    Destination chosen(file);
    atomicWrite(file,"另一个程序的修改");
    rejects([&]{ chosen.write("禁止覆盖"); });
    VERIFY(readFile(file)=="另一个程序的修改");
    Destination fresh(second);
    atomicWrite(second,"同名文件");
    rejects([&]{ fresh.write("禁止覆盖"); });
    VERIFY(readFile(second)=="同名文件");
    Destination moved(second);
    fs::remove(second);
    rejects([&]{ moved.write("禁止恢复"); });
    VERIFY(!fs::exists(second));
    VERIFY(fromBase64(base64("a\0bc"sv))=="a\0bc"sv);
    VERIFY(wide(utf8(L"汉字 💡"))==L"汉字 💡");
}

void history(const Path& dir) {
    Storage storage(dir/L"配置");
    auto path=dir/L"文稿.md";
    auto doc=Document::untitled();
    storage.storeDraft(doc,"恢复内容");
    VERIFY(storage.drafts({doc.key}).empty() && storage.drafts({}).size()==1);
    VERIFY(storage.draft(doc.key).at("text")=="恢复内容");
    storage.discard(doc);
    VERIFY(storage.drafts({}).empty());
    rejects([&]{storage.draft("../文稿");});
    for (int n=0;n<14;++n) {
        doc.save(doc.key,"版本 "+std::to_string(n),path);
        storage.remember(doc);
    }
    auto old=storage.versions(path);
    VERIFY(old.size()==10);
    auto key=old[0].at("id").get<std::string>();
    VERIFY(storage.version(path,key)=="版本 13");
    rejects([&]{storage.version(dir/L"另一个.md",key);});
    storage.clearHistory(path);
    VERIFY(storage.versions(path).empty() && readFile(path)=="版本 13");
    storage.prefs["theme"]="paper";
    storage.addRecent(path);
    Storage restored(storage.folder);
    VERIFY(restored.prefs.at("theme")=="paper" && restored.recent==storage.recent);
}
void settings(const Path& dir) {
    const auto folder=dir/L"双进程",file=folder/L"preferences.json";
    fs::create_directory(folder);
    atomicWrite(file,"{broken config");
    Storage a(folder);
    VERIFY(a.repaired && a.prefs.empty() && !a.placement.is_object());
    a.change(Json{{"mode","writing"},{"size",16}});
    bool backup=false;
    for (const auto& entry:fs::directory_iterator(folder))
        if (entry.path()!=file && readFile(entry.path())=="{broken config") backup=true;
    VERIFY(backup);
    auto damaged=Json::parse(R"({
        "prefs":{"remote":"true","autoSave":1,"theme":7,"nativeSize":0,"size":10000,
                 "leading":1.5,"mode":"bad","versions":false,"unknown":"value"},
        "recent":[false,"relative.md","x\u0000y"],
        "placement":{"x":false,"width":1e12,"maximized":"yes"}
    })");
    damaged["recent"].push_back(pathString(dir/L"一.md"));
    atomicWrite(file,damaged.dump());
    Storage b(folder);
    VERIFY(b.repaired && b.recent.size()==1 && b.placement.is_null());
    VERIFY(b.prefs.size()==2 && b.prefs["versions"]==false && b.prefs["leading"]==1.5);
    rejects([&]{b.change(Json{{"theme","dark"},{"remote",1}});});
    VERIFY(!b.prefs.contains("theme"));
    b.change(Json{{"theme","light"}});
    Storage native(folder);
    Storage full(folder);
    VERIFY(!native.repaired);
    native.change(Json{{"nativeSize",19}});
    full.change(Json{{"theme","dark"}});
    native.addRecent(dir/L"新.md");
    full.addRecent(dir/L"新二.md");
    Storage merged(folder);
    VERIFY(merged.prefs["nativeSize"]==19 && merged.prefs["theme"]=="dark");
    VERIFY(merged.recent.size()==3 && merged.recent.front()==dir/L"新二.md");
    merged.clearRecent();
    native.write();
    VERIFY(Storage(folder).recent.empty());
    native.change(Json{{"rememberRecent",false}});
    full.addRecent(dir/L"保密.md");
    VERIFY(Storage(folder).recent.empty());
    Document d=Document::untitled();
    native.storeDraft(d,"活动文稿");
    {
        Handle held,other;
        native.hold(held,d.key);
        VERIFY(full.drafts({}).empty());
        rejects([&]{full.hold(other,d.key);});
    }
    VERIFY(full.drafts({}).size()==1);
    auto draft=folder/L"Recovery"/(d.key+".json");
    atomicWrite(draft,Json{{"name",123},{"text","damaged"},{"date",now()}}.dump());
    VERIFY(full.drafts({}).empty());
    rejects([&]{full.draft(d.key);});
}
void folders(const Path& dir) {
    auto root=dir/L"文稿目录";
    fs::create_directory(root);
    auto entry=inspect(root,root);
    auto sub=organize(entry,"newFolder","笔记");
    auto file=organize(inspect(root,sub),"newFile","第一章");
    VERIFY(file.filename()==L"第一章.md");
    atomicWrite(file,"a\r\n中文 Hello world\r\n");
    auto copy=organize(inspect(root,file),"duplicate","第二章");
    VERIFY(readFile(copy)==readFile(file));
    auto renamed=organize(inspect(root,copy),"rename","第三章.md");
    VERIFY(fs::exists(renamed) && !fs::exists(copy));
    VERIFY(listFiles(root,sub).size()==2 && listFiles(root,dir).empty());
    rejects([&]{organize(entry,"rename","test");});
    for (auto name:{"../越界",".hidden","foo\\bar","nul","CON.txt","C:bad","test*","a|b","bad."})
        rejects([&]{organize(entry,"newFile",name);});
    rejects([&]{organize(inspect(root,file),"newFile","第一章.md");});
    VERIFY(!inside(root,dir/L"文稿目录2") && inside(root,file));
    VERIFY(resolveLink(sub,"%E7%AC%AC%E4%B8%80%E7%AB%A0.md")==file);
    rejects([&]{resolveLink(root,"//example.invalid/remote.md");});
    rejects([&]{resolveLink(root,"a.md:stream");});
    auto results=search(root,"heLLo",true,[]{return false;});
    VERIFY(results.size()==2 && results[0].at("line")==2);
    VERIFY(search(root,"第一",false,[]{return false;}).size()==1);
    VERIFY(search(root,"hello",true,[]{return true;}).empty());
}
void images(const Path& dir) {
    auto root=dir/L"课程", backup=dir/L"副本";
    fs::create_directory(root); fs::create_directory(backup);
    auto doc=root/L"笔记.md", dest=backup/L"笔记副本.md", folder=backup/L"笔记副本.assets";
    atomicWrite(doc,"原文");
    atomicWrite(root/L"图.png","data");
    atomicWrite(root/L"图#二.png","data2");
    atomicWrite(dir/L"外.png","private");
    fs::create_hard_link(root/L"图.png",root/L"别名.png");
    auto refs=[](const std::string& text, const std::vector<std::string>& tokens) {
        Json list=Json::array();
        for (auto& item:tokens) {
            auto start=wide(text).find(wide(item));
            list.push_back(Json{{"from",start},{"to",start+wide(item).size()},{"raw",item}});
        }
        return list;
    };
    std::string text="😊 ![一](图.png?v=1) ![同](别名.png) ![二](图%23二.png#panel)";
    auto input=refs(text,{"图.png?v=1","别名.png","图%23二.png#panel"});
    {
        ImageCopy copy;
        auto edited=copy.prepare(root,doc,dest,text,input);
        VERIFY(edited=="😊 ![一](笔记副本.assets/图.png?v=1) ![同](笔记副本.assets/图.png) ![二](笔记副本.assets/图%23二.png#panel)");
        VERIFY(copy.changes.size()==3 && !fs::exists(folder/L"别名.png"));
    }
    VERIFY(!fs::exists(folder));
    fs::create_directory(folder);
    atomicWrite(folder/L"图.png","existing");
    {
        ImageCopy copy;
        auto edited=copy.prepare(root,doc,dest,text,input);
        VERIFY(edited.find("笔记副本.assets/图-1.png")!=std::string::npos);
        copy.commit();
    }
    VERIFY(readFile(folder/L"图.png")=="existing" && readFile(folder/L"图-1.png")=="data");
    VERIFY(localImage(root,doc,"图%23二.png#panel").data=="data2");
    VERIFY(insertImage(doc,root/L"图#二.png")=="图%23二.png");
    VERIFY(insertImage({},root/L"图.png")=="data:image/png;base64,ZGF0YQ==");
    rejects([&]{ localImage(root,doc,"%2e%2e%2f外.png"); });
    rejects([&]{ ImageCopy copy; copy.prepare(root,doc,dest,"![](../外.png)",refs("![](../外.png)",{"../外.png"})); });
    rejects([&]{ ImageCopy copy; copy.prepare(root,doc,dest,text+"x",refs("图.png",{"图.png"})); });
    VERIFY(readFile(root/L"图.png")=="data" && readFile(doc)=="原文");
}
void preview() {
    auto render=[](std::wstring_view text) {return renderNative(text,16,0,RGB(0,103,184),0,0,720);};
    auto result=render(L"# 一级标题\n\n## *子项* 🌷\n\n> Test **bold** &amp; `code`\n\n- [x] yes\n- [ ] no\n\n"
                       L"| A | B |\n|---|---|\n| 1 | 2 |\n\n![alt](data:image/svg+xml;base64,ABC)\n\n"
                       L"~~~rtf\n{\\object\\field dangerous}\n~~~\n");
    VERIFY(result.chapters.size()==2 && result.chapters[0].title==L"一级标题");
    VERIFY(result.chapters[1].level==2 && result.chapters[1].source>6);
    VERIFY(result.chapters[1].title==L"子项 🌷");
    VERIFY(result.rtf.starts_with("{\\rtf1") && result.rtf.ends_with('}'));
    VERIFY(result.rtf.find("{\\b bold}")!=std::string::npos);
    VERIFY(result.rtf.find("\\tab ")!=std::string::npos);
    VERIFY(result.rtf.find("data:image")==std::string::npos);
    VERIFY(result.rtf.find("\\{\\\\object\\\\field dangerous\\}")!=std::string::npos);
    VERIFY(render(L"").chapters.empty());
    VERIFY(render(L"~~~\n# not a heading\n~~~\n\n标题\n====").chapters.size()==1);
}
int main() {
    try {
        auto dir=fs::temp_directory_path()/("studio-test-"+id());
        fs::create_directory(dir);
        Finally clear{[&]{std::error_code ec;fs::remove_all(dir,ec);}};
        encodings(dir);
        protections(dir);
        history(dir);
        settings(dir);
        folders(dir);
        images(dir);
        preview();
        std::cout<<"Passed "<<checks<<" native checks.\n";
        return 0;
    } catch (const std::exception& e) {
        std::cerr<<"After "<<checks<<" checks: "<<reason(e)<<"\n";
        return 1;
    }
}
