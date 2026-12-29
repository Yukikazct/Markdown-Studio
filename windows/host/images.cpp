#include "images.h"

namespace studio {
namespace {
std::string_view imageName(std::string_view url) {
    auto name=url.substr(0,url.find_first_of("?#"));
    if (isImage(wide(unescapeUrl(name)))) return name;
    return url;
}
std::string escapedName(const Path& filename) {
    std::string out;
    const char* hex="0123456789ABCDEF";
    for (unsigned char c:utf8(filename.wstring())) {
        if (c>=128 || isalnum(c) || c=='.' || c=='_' || c=='~' || c=='-') out+=(char)c;
        else { out+='%'; out+=hex[c>>4]; out+=hex[c&15]; }
    }
    return out;
}
std::string sourceUrl(std::string_view raw, bool html) {
    std::string out;
    for (size_t i=0;i<raw.size();++i) {
        char c=raw[i];
        if (!html && c=='\\' && i+1<raw.size() && (unsigned char)raw[i+1]<128 && ispunct((unsigned char)raw[i+1])) {
            out+=raw[++i]; continue;
        }
        if (c=='&') {
            const auto end=raw.find(';',i+1);
            if (end!=raw.npos && end-i<=12) {
                auto name=lower(wide(raw.substr(i+1,end-i-1)));
                if (name==L"amp") c='&';
                else if (name==L"quot") c='"';
                else if (name==L"apos") c='\'';
                else if (name==L"lt") c='<';
                else if (name==L"gt") c='>';
                else if (name.starts_with(L"#")) {
                    const bool hex=name.starts_with(L"#x");
                    wchar_t* tail=nullptr;
                    auto n=wcstoul(name.c_str()+(hex?2:1),&tail,hex?16:10);
                    if (*tail || !n || n>0x10ffff || (n>=0xd800 && n<=0xdfff)) throw ImageProblem("无效的图片路径。");
                    if (n<65536) out+=utf8(std::wstring(1,(wchar_t)n));
                    else {
                        n-=65536;
                        out+=utf8(std::wstring{(wchar_t)(0xd800+(n>>10)),(wchar_t)(0xdc00+(n&1023))});
                    }
                    i=end;
                    continue;
                } else { out+=c; continue; }
                i=end;
            }
        }
        out+=c;
    }
    return html?utf8(trim(wide(out))):out;
}
std::string htmlSuffix(std::string_view s) {
    std::string out;
    for (char c:s) {
        if (c=='&') out+="&amp;";
        else if (c=='"') out+="&quot;";
        else if (c=='\'') out+="&#39;";
        else out+=c;
    }
    return out;
}
struct ImageHandle {
    Handle file;
    Path path;
    std::array<DWORD,3> identity;
    ImageHandle(const Path& root, const Path& doc, const Path& source) {
        if (!isImage(source) || !allowed(root,doc,source)) throw ImageProblem("图片不在允许的目录中。");
        file.reset(CreateFileW(source.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,nullptr));
        BY_HANDLE_FILE_INFORMATION info{};
        if (!file || GetFileType(file.value)!=FILE_TYPE_DISK || !GetFileInformationByHandle(file.value,&info) ||
            (info.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)) throw ImageProblem("图片不存在或无法读取。");
        std::wstring finalName(32768,L'\0');
        auto length=GetFinalPathNameByHandleW(file.value,finalName.data(),(DWORD)finalName.size(),FILE_NAME_NORMALIZED);
        if (!length || length>=finalName.size()) throw ImageProblem("无法验证图像位置。");
        finalName.resize(length);
        if (finalName.starts_with(L"\\\\?\\UNC\\")) finalName=L"\\\\"+finalName.substr(8);
        else if (finalName.starts_with(L"\\\\?\\")) finalName.erase(0,4);
        path=finalName;
        if (!isImage(path) || !allowed(root,doc,path)) throw ImageProblem("图片实际位置超出了允许的目录。");
        identity={info.dwVolumeSerialNumber,info.nFileIndexHigh,info.nFileIndexLow};
    }
};
Path ensureFolder(const Path& doc, bool& made) {
    auto base=actual(doc.parent_path());
    auto folder=base/(doc.stem().wstring()+L".assets");
    if (reparse(folder)) throw Error("图片目录不能是符号链接或重解析点。");
    if (!fs::exists(folder)) made=fs::create_directory(folder);
    if (!fs::is_directory(folder) || reparse(folder) || !inside(base,folder)) throw Error("不能使用这个图片目录。");
    return folder;
}
} // namespace

ImageSource localImage(const Path& root, const Path& doc, std::string_view url) {
    auto source=resolveLink(doc.empty()?root:doc.parent_path(),imageName(url));
    ImageHandle h(root,doc,source);
    return {readAll(h.file.value,64*MiB),mime(h.path)};
}
std::string insertImage(const Path& doc, const Path& file, const Json& clipboard) {
    Path name=file.empty()?pathOf(clipboard.at("name")).filename():file.filename();
    if (name.extension().empty() && file.empty()) name=L"image.png";
    if (!isImage(name)) throw Error("请选择支持的图像文件。");
    if (!file.empty() && !doc.empty() && inside(doc.parent_path(),file) && isImage(actual(file))) {
        auto rel=fs::relative(file,doc.parent_path());
        std::string url;
        for (const auto& part:rel) { if (!url.empty()) url+='/'; url+=escapedName(part); }
        return url;
    }
    auto data=file.empty()?fromBase64(clipboard.at("base64").get_ref<const std::string&>()):readFile(file,64*MiB);
    if (data.size()>64*MiB) throw Error("请插入不超过 64 MB 的图像。");
    if (doc.empty()) return "data:"+mime(name)+";base64,"+base64(data);
    bool made=false;
    auto folder=ensureFolder(doc,made);
    auto asset=folder/((file.empty()?L"image":name.stem().wstring())+L"-"+wide(id().substr(0,8))+name.extension().wstring());
    atomicWrite(asset,data,false);
    return escapedName(folder.filename())+"/"+escapedName(asset.filename());
}

ImageCopy::~ImageCopy() {
    for (auto& h:created) {
        FILE_DISPOSITION_INFO discard{TRUE};
        SetFileInformationByHandle(h->value,FileDispositionInfo,&discard,sizeof(discard));
    }
    created.clear();
    if (madeFolder) RemoveDirectoryW(folder.c_str());
}
void ImageCopy::commit() {
    created.clear();
    madeFolder=false;
}
std::string ImageCopy::prepare(const Path& root, const Path& doc, const Path& dest, const std::string& text, const Json& refs) {
    if (doc.empty() || refs.empty() || samePath(doc.parent_path(),dest.parent_path())) return text;
    if (reparse(dest)) throw Error("请直接选择目标文稿，不能通过链接另存图片。");
    const auto source=wide(text); // CodeMirror ranges are UTF-16 code unit offsets.
    std::map<std::array<DWORD,3>,std::string> urls;
    for (auto& ref:refs) {
        auto from=ref.at("from").get<size_t>(),to=ref.at("to").get<size_t>();
        auto raw=ref.at("raw").get<std::string>();
        if (from>=to || to>source.size() || utf8(std::wstring_view(source).substr(from,to-from))!=raw)
            throw Error("图片引用位置发生变化，请重新保存。");
        const auto html=ref.value("html",false);
        auto url=sourceUrl(raw,html);
        if (url.empty() || url.find_first_of("/\\#?")==0 || url.find(':')<url.find_first_of("?#")) continue;
        const auto name=imageName(url);
        auto path=Path(wide(unescapeUrl(name)));
        if (path.has_root_name() || path.has_root_directory()) throw ImageProblem("图片须使用相对路径。");
        ImageHandle h(root,doc,resolveLink(doc.parent_path(),name));
        auto& output=urls[h.identity];
        if (output.empty()) {
            if (folder.empty()) folder=ensureFolder(dest,madeFolder);
            if (reparse(folder) || !inside(dest.parent_path(),folder)) throw Error("目标图片目录发生变化。");
            Path target;
            auto out=std::make_unique<Handle>();
            for (unsigned n=0;n<10000;++n) {
                auto suffix=n?L"-"+std::to_wstring(n):L"";
                target=folder/(h.path.stem().wstring()+suffix+h.path.extension().wstring());
                out->reset(CreateFileW(target.c_str(),GENERIC_WRITE|DELETE,FILE_SHARE_READ,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
                if (*out) break;
                if (GetLastError()!=ERROR_FILE_EXISTS) fail("无法创建图片副本");
            }
            if (!*out) throw Error("已存在过多同名图片。");
            auto destHandle=out->value;
            created.push_back(std::move(out));
            std::vector<char> buffer(256*1024);
            for (;;) {
                DWORD got=0, sent=0;
                if (!ReadFile(h.file.value,buffer.data(),(DWORD)buffer.size(),&got,nullptr)) fail("图片读取失败");
                if (!got) break;
                if (!WriteFile(destHandle,buffer.data(),got,&sent,nullptr) || got!=sent) fail("图片复制失败");
            }
            if (!FlushFileBuffers(destHandle)) fail("图片写入失败");
            output=escapedName(folder.filename())+"/"+escapedName(target.filename());
        }
        auto suffix=url.substr(name.size());
        auto link=output+(html?htmlSuffix(suffix):suffix);
        if (!ref.contains("uses")) {
            changes.push_back(Json{{"from",from},{"to",to},{"insert",link}});
        } else {
            auto title=ref.value("title","");
            if (!title.empty() && !trim(std::wstring_view(source).substr(to)).starts_with(wide(title))) throw Error("图片标题发生变化。");
            if (!title.empty()) link+=" "+title;
            for (const auto& use:ref.at("uses")) {
                auto a=use.at("from").get<size_t>(),b=use.at("to").get<size_t>();
                if (!a || a>b || b>source.size() || source[a-1]!=']' || (b>a && (source[a]!='[' || source[b-1]!=']')))
                    throw Error("图片引用已经失效。");
                changes.push_back(Json{{"from",a},{"to",b},{"insert","("+link+")"}});
            }
        }
    }
    std::sort(changes.begin(),changes.end(),[](const Json& a,const Json& b){return a.at("from")<b.at("from");});
    std::wstring result;
    size_t offset=0;
    for (auto& change:changes) {
        auto from=change.at("from").get<size_t>();
        if (from<offset) throw Error("图片引用范围重叠，已停止保存。");
        result.append(source,offset,from-offset);
        result+=wide(change.at("insert").get_ref<const std::string&>());
        offset=change.at("to").get<size_t>();
    }
    result.append(source,offset);
    return utf8(result);
}
} // namespace studio
