#include "storage.h"
#include "library.h"

namespace studio {
namespace {
Json readJson(const Path& file, size_t limit = 4*MiB) {
    try { return Json::parse(readFile(file,limit)); } catch (...) { return nullptr; }
}
std::vector<Path> listJson(const Path& folder) {
    std::vector<Path> result;
    if (!fs::is_directory(folder) || reparse(folder)) return result;
    for (const auto& entry:fs::directory_iterator(folder,fs::directory_options::skip_permission_denied)) {
        if (entry.is_regular_file() && !reparse(entry.path()) && entry.path().extension()==L".json")
            result.push_back(entry.path());
    }
    return result;
}
bool identifier(const std::string& s) {
    return s.size()==36 && s.find_first_not_of("abcdef0123456789-")==s.npos;
}
bool inRange(const Json& v, int low, int high) {
    return v.is_number_integer() && v>=low && v<=high;
}
bool validSetting(const std::string& key, const Json& value) {
    static const std::set<std::string> flags{
        "numberEquations","cjk","resume","progress","smartPaste","remote","autoSave","versions","startBlank",
        "focusMode","typewriter","sideVisible","flat","nativeWrap","rememberRecent","pageNumbers","firstIndent"
    };
    static const std::map<std::string,std::set<std::string>> choices{
        {"theme",{"auto","light","paper","dark","blue"}},{"font",{"serif","sans","mono"}},
        {"engine",{"mathjax","katex"}},{"mode",{"writing","source","preview","split"}},
        {"nativeMode",{"source","preview","split"}},{"sideTab",{"files","outline"}},
        {"paper",{"A4","A5","Letter"}},{"layout",{"paper","report","notes"}},
        {"bodyFont",{"SimSun","Microsoft YaHei","KaiTi","FangSong"}},
        {"submitFormat",{"docx","pdf","zip"}}
    };
    if (flags.contains(key)) return value.is_boolean();
    if (auto it=choices.find(key);it!=choices.end())
        return value.is_string() && it->second.contains(value.get_ref<const std::string&>());
    if (key=="size") return inRange(value,12,32);
    if (key=="nativeSize") return inRange(value,10,48);
    if (key=="leading") return value.is_number() && value>=1.2 && value<=3;
    if (key=="width") return inRange(value,420,2000);
    if (key=="sideWidth") return value.is_number() && value>=120 && value<=1200;
    if (key=="bodySize") return value==10.5 || value==12 || value==14;
    if (key=="lineSpacing") return value==1.25 || value==1.5 || value==2;
    if (key=="margin") return inRange(value,15,35);
    return false;
}
Json cleanSettings(const Json& source, bool& bad) {
    Json result=Json::object();
    if (!source.is_object()) {bad=!source.is_null() || bad;return result;}
    for (const auto& [key,value]:source.items()) {
        if (validSetting(key,value)) result[key]=value;
        else bad=true;
    }
    return result;
}
Json cleanPlacement(const Json& v, bool& bad) {
    if (v.is_null()) return nullptr;
    if (v.is_object() && v.contains("x") && v.contains("y") && v.contains("width") && v.contains("height") &&
        inRange(v["x"],-100000,100000) && inRange(v["y"],-100000,100000) &&
        inRange(v["width"],400,32768) && inRange(v["height"],240,32768) &&
        (!v.contains("maximized") || v["maximized"].is_boolean())) return v;
    bad=true;
    return nullptr;
}
std::vector<Path> cleanRecent(const Json& paths, bool& bad) {
    std::vector<Path> files;
    if (!paths.is_array()) {bad=!paths.is_null() || bad;return files;}
    std::set<std::wstring> seen;
    for (const auto& item:paths) {
        if (files.size()>=20) break;
        try {
            auto file=pathOf(item);
            if (!file.is_absolute() || file.native().size()>32767 || !markdown(file)) {bad=true;continue;}
            if (seen.insert(lower(file.native())).second) files.push_back(file);
        } catch (...) {bad=true;}
    }
    return files;
}
Json configuration(const Path& file, bool& bad) {
    if (!fs::exists(file)) return Json::object();
    auto data=readJson(file);
    if (data.is_object()) return data;
    bad=true;
    return Json::object();
}
std::wstring lease(const std::string& key) {
    return L"Local\\MarkdownStudio.Draft."+wide(key);
}
bool held(const std::string& key) {
    Handle active(OpenEventW(SYNCHRONIZE,FALSE,lease(key).c_str()));
    return !!active;
}
bool validDraft(const Json& v) {
    if (!v.is_object() || !v.contains("text") || !v["text"].is_string() ||
        !v.contains("date") || !v["date"].is_number_integer() || v["date"]<0 || v["date"]>8640000000000000LL ||
        (v.contains("name") && !v["name"].is_string())) return false;
    try {if (v.contains("path")) pathOf(v["path"]);} catch (...) {return false;}
    return true;
}
} // namespace
Storage::Storage(Path root):folder(std::move(root)) {
    fs::create_directories(folder);
    load();
}
void Storage::load() {
    auto data=configuration(folder/"preferences.json",repaired);
    savedPrefs=prefs=cleanSettings(data["prefs"],repaired);
    savedPlacement=placement=cleanPlacement(data["placement"],repaired);
    savedRecent=recent=cleanRecent(data["recent"],repaired);
}
void Storage::change(const Json& patch) {
    if (!patch.is_object()) throw Error("设置格式无效。");
    for (const auto& [k,v]:patch.items()) if (!validSetting(k,v)) throw Error("设置项或数值无效。");
    auto previous=prefs;
    prefs.update(patch);
    try {write();} catch (...) {prefs=std::move(previous);throw;}
}
void Storage::write(bool clear) {
    // The RichEdit and WebView2 executables share a profile. Apply only the
    // changes since this process's last write to avoid resurrecting stale data.
    auto name=L"Local\\MarkdownStudio.Config."+wide(sha256(utf8(lower(actual(folder).wstring()))));
    Handle mutex(CreateMutexW(nullptr,FALSE,name.c_str()));
    if (!mutex) fail("无法访问偏好设置");
    auto state=WaitForSingleObject(mutex.value,2500);
    if (state!=WAIT_OBJECT_0 && state!=WAIT_ABANDONED) throw Error("设置正在由另一窗口保存，请稍后再试。");
    Finally unlock{[&]{ReleaseMutex(mutex.value);}};
    const auto file=folder/"preferences.json";
    bool bad=false;
    auto data=configuration(file,bad);
    auto combined=cleanSettings(data["prefs"],bad);
    auto bounds=cleanPlacement(data["placement"],bad);
    auto merged=cleanRecent(data["recent"],bad);
    if (bad) {
        auto backup=folder/("preferences-damaged-"+id()+".json");
        if (!CopyFileW(file.c_str(),backup.c_str(),TRUE)) fail("无法备份损坏的配置");
    }
    for (const auto& [k,v]:prefs.items())
        if (!savedPrefs.contains(k) || savedPrefs[k]!=v) combined[k]=v;
    if (savedPlacement!=placement) bounds=placement;
    if (clear || !combined.value("rememberRecent",true)) merged.clear();
    else if (recent!=savedRecent) {
        for (const auto& old:savedRecent)
            if (std::find(recent.begin(),recent.end(),old)==recent.end()) std::erase(merged,old);
        for (auto it=recent.rbegin();it!=recent.rend();++it) {
            if (*it!=recent.front() && std::find(savedRecent.begin(),savedRecent.end(),*it)!=savedRecent.end()) continue;
            std::erase_if(merged,[&](const auto& other){return lower(other.native())==lower(it->native());});
            merged.insert(merged.begin(),*it);
        }
        if (merged.size()>20) merged.resize(20);
    }
    Json paths=Json::array();
    for (const auto& p:merged) paths.push_back(pathString(p));
    atomicWrite(file,Json{{"prefs",combined},{"recent",paths},{"placement",bounds}}.dump());
    savedRecent=recent=std::move(merged);
    savedPrefs=prefs;
    savedPlacement=placement;
}
void Storage::clearRecent() {write(true);}
void Storage::addRecent(const Path& file) {
    if (file.empty() || !prefs.value("rememberRecent",true)) return;
    std::erase_if(recent,[&](const auto& other){return lower(other.native())==lower(file.native());});
    recent.insert(recent.begin(),file);
    if (recent.size()>20) recent.resize(20);
    write();
}
void Storage::hold(Handle& handle, const std::string& key) const {
    if (key.empty()) {handle.reset();return;}
    if (!identifier(key)) throw Error("无效的草稿编号。");
    SetLastError(ERROR_SUCCESS);
    HANDLE ticket=CreateEventW(nullptr,TRUE,FALSE,lease(key).c_str());
    if (!ticket) fail("无法保护恢复草稿");
    if (GetLastError()==ERROR_ALREADY_EXISTS) {
        CloseHandle(ticket);
        throw Error("这份文稿已在另一个窗口中打开。");
    }
    handle.reset(ticket);
}
Path Storage::draftPath(const Document& doc) const { return folder/L"Recovery"/(doc.key+".json"); }
void Storage::storeDraft(const Document& doc, const std::string& text) const {
    if ((!doc.recovery || !doc.recoveredFrom.empty()) && text==doc.base.body) { discard(doc); return; }
    const auto p=draftPath(doc);
    fs::create_directories(p.parent_path());
    Json data={{"date",now()},{"name",doc.name()},{"path",pathString(doc.file)},{"text",text}};
    atomicWrite(p,data.dump());
}
void Storage::discard(const Document& doc) const {
    std::error_code ec;
    fs::remove(draftPath(doc),ec);
}
Json Storage::drafts(const std::set<std::string>& active) const {
    Json result=Json::array();
    for (const auto& file:listJson(folder/"Recovery")) {
        auto key=utf8(file.stem().wstring());
        if (active.contains(key) || !identifier(key) || held(key)) continue;
        Json data=readJson(file,512*MiB);
        if (!validDraft(data)) continue;
        result.push_back(Json{{"id",key},{"name",data.value("name","未命名")},{"date",data["date"]},
            {"path",data["path"].is_string()?data["path"]:Json("")}});
    }
    std::sort(result.begin(),result.end(),[](const Json& a,const Json& b){return a.at("date")>b.at("date");});
    return result;
}
Json Storage::draft(std::string key) const {
    if (!identifier(key)) throw Error("找不到这份草稿。");
    auto file=folder/L"Recovery"/(key+".json");
    if (reparse(file.parent_path()) || reparse(file)) throw Error("无法读取这份草稿。");
    Json data=readJson(file,512*MiB);
    if (!validDraft(data)) throw Error("草稿不存在或已损坏。");
    return data;
}
void Storage::finishRecovery(Document& doc) const {
    if (doc.recovery || doc.dirty || doc.file.empty() || doc.recoveredFrom.empty()) return;
    auto origin=std::exchange(doc.recoveredFrom,{});
    try {
        auto record=draft(origin);
        // Another open process could already have written a newer recovery.
        if (record.at("date")!=doc.recoveredAt) return;
        std::error_code ec;
        fs::remove(folder/L"Recovery"/(origin+".json"),ec);
    } catch (...) { /* A failure here must not turn a successful save into an error. */ }
}
Path Storage::versionsFor(const Path& file) const {
    if (file.empty()) throw Error("保存后才能查看历史版本。");
    return folder/L"Versions"/sha256(utf8(lower(actual(file).wstring())));
}
Json Storage::versions(const Path& file) const {
    Json result=Json::array();
    if (file.empty()) return result;
    for (const auto& entry:listJson(versionsFor(file))) {
        const auto key=utf8(entry.stem().wstring());
        if (key.size()!=50 || key[13]!='-' || !identifier(key.substr(14)) ||
            key.find_first_not_of("0123456789")!=13) continue;
        result.push_back(Json{{"id",key},{"date",std::stoll(key.substr(0,13))}});
    }
    std::sort(result.begin(),result.end(),[](const Json& a,const Json& b){return a.at("id")>b.at("id");});
    return result;
}
void Storage::remember(const Document& doc) const {
    if (doc.file.empty() || doc.bytes.size()>12*MiB) return;
    const auto dir=versionsFor(doc.file);
    fs::create_directories(dir);
    auto list=versions(doc.file);
    const auto stamp=std::max<int64_t>(now(),list.empty()?0:list[0].at("date").get<int64_t>()+1);
    auto file=dir/(std::to_string(stamp)+"-"+id()+".json");
    atomicWrite(file,Json{{"text",doc.base.body}}.dump(),false);
    for (size_t i=9;i<list.size();++i) fs::remove(dir/(list[i].at("id").get<std::string>()+".json"));
}
std::string Storage::version(const Path& file, const std::string& key) const {
    for (const auto& old:versions(file)) if (old.at("id")==key) {
        auto data=readJson(versionsFor(file)/(key+".json"),80*MiB);
        if (data.is_object() && data["text"].is_string()) return data["text"].get<std::string>();
    }
    throw Error("找不到该历史版本。");
}
void Storage::clearHistory(const Path& file) const {
    for (const auto& old:versions(file)) fs::remove(versionsFor(file)/(old.at("id").get<std::string>()+".json"));
}
} // namespace studio
