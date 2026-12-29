#include "library.h"

namespace studio {
namespace {
const std::map<std::wstring,std::string> types{
    {L".png","png"},{L".jpg","jpeg"},{L".jpeg","jpeg"},{L".svg","svg+xml"},{L".avif","avif"},{L".gif","gif"},
    {L".apng","apng"},{L".bmp","bmp"},{L".ico","x-icon"},{L".webp","webp"},{L".tif","tiff"},{L".tiff","tiff"}
};
int digit(char c) {
    if (c>='0' && c<='9') return c-'0';
    if (c>='a' && c<='f') return c-'a'+10;
    if (c>='A' && c<='F') return c-'A'+10;
    return -1;
}
std::string excerpt(std::wstring_view line, size_t match) {
    size_t start=match>36?match-36:0,end=std::min(line.size(),match+68);
    if (start && IS_LOW_SURROGATE(line[start])) --start;
    if (end<line.size() && IS_LOW_SURROGATE(line[end])) ++end;
    return utf8(trim(line.substr(start,end-start)));
}
} // namespace
bool markdown(const Path& file) {
    static const std::set<std::wstring> exts{L".md",L".markdown",L".mdown",L".mkdn",L".mkd",L".mdx",L".txt",L".qmd"};
    return exts.contains(lower(file.extension().wstring()));
}
bool isImage(const Path& file) { return types.contains(lower(file.extension().wstring())); }
std::string mime(const Path& file) { return "image/"+types.at(lower(file.extension().wstring())); }
std::string unescapeUrl(std::string_view value) {
    std::string result;
    for (size_t i=0;i<value.size();++i) {
        if (value[i]=='%' && i+2<value.size() && digit(value[i+1])>=0 && digit(value[i+2])>=0) {
            result+=(char)(digit(value[i+1])*16+digit(value[i+2]));
            i+=2;
        } else result+=value[i];
    }
    return result;
}
Path resolveLink(const Path& base, std::string_view link) {
    auto value=wide(unescapeUrl(link));
    if (lower(value.substr(0,8))==L"file:///") value.erase(0,8);
    std::replace(value.begin(),value.end(),L'/',L'\\');
    if (value.empty() || value.find(L'\0')!=value.npos || value.starts_with(L"\\\\") ||
        value.find(L':',2)!=value.npos || (value.size()>1 && value[1]==':' && (value.size()<3 || value[2]!='\\')))
        throw Error("不支持这种链接。");
    Path name(value);
    if (name.is_absolute()) return name.lexically_normal();
    if (base.empty() || name.has_root_name() || name.has_root_directory()) throw Error("请先选择文稿目录。");
    return (base/name).lexically_normal();
}
bool allowed(const Path& root, const Path& current, const Path& file) {
    if (file.empty() || !file.is_absolute()) return false;
    return inside(root,file) || (!current.empty() && inside(current.parent_path(),file));
}

Json listFiles(const Path& root, const Path& dir) {
    static const std::set<std::wstring> skip{L"node_modules",L"__pycache__",L"vendor",L"target",L"$recycle.bin",L"system volume information"};
    Json result=Json::array();
    if (!inside(root,dir) || !fs::is_directory(dir)) return result;
    struct Row { Path file; std::wstring name; bool folder; };
    std::vector<Row> rows;
    for (const auto& item:fs::directory_iterator(dir,fs::directory_options::skip_permission_denied)) {
        auto name=item.path().filename().wstring();
        if (name.starts_with(L".") || skip.contains(lower(name))) continue;
        auto attrs=GetFileAttributesW(item.path().c_str());
        if (attrs==INVALID_FILE_ATTRIBUTES || (attrs&(FILE_ATTRIBUTE_HIDDEN|FILE_ATTRIBUTE_SYSTEM))) continue;
        const bool folder=attrs&FILE_ATTRIBUTE_DIRECTORY;
        if (attrs&FILE_ATTRIBUTE_REPARSE_POINT) {
            // OneDrive cloud placeholders are not symbolic links. Still check the final path.
            if (fs::is_symlink(item) || !inside(root,item.path()) || (folder && !(attrs&FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS))) continue;
        }
        if (folder || markdown(item.path())) rows.push_back({item.path(),std::move(name),folder});
    }
    std::sort(rows.begin(),rows.end(),[](const auto& a,const auto& b){
        return a.folder!=b.folder ? a.folder : StrCmpLogicalW(a.name.c_str(),b.name.c_str())<0;
    });
    for (const auto& item:rows)
        result.push_back(Json{{"file",pathString(item.file)},{"name",utf8(item.name)},{"dir",item.folder}});
    return result;
}
Json search(const Path& root, const std::string& query, bool full, const std::function<bool()>& canceled) {
    const auto term=lower(trim(wide(query)));
    Json result=Json::array();
    if (root.empty()) return result;
    std::deque<Path> queue{root};
    while (!queue.empty()) {
        if (canceled()) return Json::array();
        auto dir=queue.front(); queue.pop_front();
        Json entries;
        try { entries=listFiles(root,dir); } catch (...) { continue; }
        for (auto& row:entries) {
            if (canceled()) return Json::array();
            auto p=pathOf(row.at("file"));
            if (row.at("dir")==true) { queue.push_back(p); continue; }
            auto relative=p.lexically_relative(root);
            row["relative"]=pathString(relative);
            if (!full || term.empty()) {
                if (lower(relative.native()).find(term)!=std::wstring::npos) result.push_back(row);
            } else try {
                if (!inside(root,p) || fs::file_size(p)>16*MiB) continue;
                auto text=wide(decode(readFile(p,16*MiB)).body);
                std::wstring_view body(text);
                int line=0;
                while (!body.empty()) {
                    if (!(line%1024) && canceled()) return Json::array();
                    ++line;
                    const auto end=body.find('\n');
                    auto raw=body.substr(0,end);
                    auto pos=lower(std::wstring(raw)).find(term);
                    if (pos!=raw.npos) {
                        row["line"]=line; row["excerpt"]=excerpt(raw,pos); result.push_back(row);
                        if (result.size()>=250) return result;
                    }
                    if (end==body.npos) break;
                    body.remove_prefix(end+1);
                }
            } catch (...) { /* Skip unreadable documents and binary data. */ }
            if (result.size()>=250) return result;
        }
    }
    return result;
}
Entry inspect(const Path& root, const Path& file) {
    if (!file.is_absolute() || !inside(root,file) || reparse(file)) throw Error("路径已变更，请重新打开文件夹。");
    bool dir=fs::is_directory(file);
    if (!dir && (!markdown(file) || !fs::is_regular_file(file))) throw Error("只能管理文稿和文件夹。");
    return {file,dir,samePath(file,root)};
}
Path organize(const Entry& item, std::string_view op, const std::string& input) {
    const bool creating=op=="newFolder" || op=="newFile";
    if (!creating && item.root) throw Error("请在文件资源管理器中管理根文件夹。");
    if (!creating && op!="rename" && !(op=="duplicate" && !item.folder)) throw Error("无法执行这项文件操作。");
    const auto folder=creating && item.folder ? item.file : item.file.parent_path();
    auto name=trim(wide(input));
    if (name.empty() || name.front()=='.' || name.back()=='.' || name.find_first_of(L"\\/:*?\"<>|")!=name.npos ||
        std::any_of(name.begin(),name.end(),[](wchar_t c){return c<32;})) throw Error("请输入有效的 Windows 文件名。");
    auto base=utf8(name.substr(0,name.find('.')));
    if (safeFilename(base)!=base && base.size()<=8) throw Error("这个名称为 Windows 保留，请换一个名称。");
    if (op!="newFolder" && !(op=="rename" && item.folder) && !markdown(name)) name+=L".md";
    auto dest=folder/name;
    if (fs::exists(dest) || reparse(dest)) throw Error("这里已有同名文件或文件夹。");
    if (op=="newFolder") {
        if (!CreateDirectoryW(dest.c_str(),nullptr)) fail("创建文件夹失败");
    } else if (op=="newFile") atomicWrite(dest,{},false);
    else if (op=="duplicate") {
        if (!CopyFileW(item.file.c_str(),dest.c_str(),TRUE)) fail("复制失败");
    } else if (!MoveFileW(item.file.c_str(),dest.c_str())) fail("重命名失败");
    return dest;
}
} // namespace studio
