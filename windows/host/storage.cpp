#include "storage.h"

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
} // namespace
Storage::Storage(Path root):folder(std::move(root)) {
    fs::create_directories(folder);
    auto data=readJson(folder/"preferences.json");
    if (!data.is_object()) return;
    if (data["prefs"].is_object()) prefs=data["prefs"];
    if (data["placement"].is_object()) placement=data["placement"];
    if (data["recent"].is_array()) for (const auto& p:data["recent"]) {
        auto file=pathOf(p);
        if (file.is_absolute() && recent.size()<20) recent.push_back(file);
    }
}
void Storage::write() const {
    Json paths=Json::array();
    for (const auto& p:recent) paths.push_back(pathString(p));
    atomicWrite(folder/"preferences.json",Json{{"prefs",prefs},{"recent",paths},{"placement",placement}}.dump());
}
void Storage::addRecent(const Path& file) {
    if (file.empty()) return;
    std::erase_if(recent,[&](const auto& other){return lower(other.native())==lower(file.native());});
    recent.insert(recent.begin(),file);
    if (recent.size()>20) recent.resize(20);
    write();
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
        if (active.contains(key) || !identifier(key)) continue;
        Json data=readJson(file,512*MiB);
        if (!data.is_object() || !data["text"].is_string() || !data["date"].is_number_integer()) continue;
        data.erase("text");
        data["id"]=key;
        result.push_back(std::move(data));
    }
    std::sort(result.begin(),result.end(),[](const Json& a,const Json& b){return a.at("date")>b.at("date");});
    return result;
}
Json Storage::draft(std::string key) const {
    if (!identifier(key)) throw Error("找不到这份草稿。");
    auto file=folder/L"Recovery"/(key+".json");
    if (reparse(file)) throw Error("无法读取这份草稿。");
    Json data=readJson(file,512*MiB);
    if (!data.is_object() || !data["text"].is_string()) throw Error("草稿不存在或已损坏。");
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
