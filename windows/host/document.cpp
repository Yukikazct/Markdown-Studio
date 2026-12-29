#include "document.h"

namespace studio {
namespace {
constexpr std::string_view invalid = "这个文件可能是二进制文件，或使用了不同的编码。请用「文件 → 指定编码打开」重试。";
constexpr std::string_view notWritable = "有些字符无法用原编码保存。请另存为 UTF-8 副本。";
struct Codec { const char* label; std::string_view bom; UINT page; };
const std::map<std::string,Codec> codecs{
    {"utf8",{"UTF-8","\xEF\xBB\xBF",CP_UTF8}},{"utf16le",{"UTF-16 LE","\xFF\xFE",1200}},
    {"utf16be",{"UTF-16 BE","\xFE\xFF",1201}},{"gb18030",{"GB18030","",54936}},{"big5",{"Big5","",950}}
};
std::wstring decodeWide(std::string_view bytes, UINT page) {
    if (bytes.empty()) return {};
    if (page==1200 || page==1201) {
        if (bytes.size()%2) throw Error(std::string(invalid));
        std::wstring result(bytes.size()/2,0);
        std::memcpy(result.data(),bytes.data(),bytes.size());
        if (page==1201) for (auto& ch:result) ch=_byteswap_ushort(ch);
        return result;
    }
    int size = MultiByteToWideChar(page,MB_ERR_INVALID_CHARS,bytes.data(),(int)bytes.size(),nullptr,0);
    if (!size) throw Error(std::string(invalid));
    std::wstring result(size,0);
    if (!MultiByteToWideChar(page,MB_ERR_INVALID_CHARS,bytes.data(),(int)bytes.size(),result.data(),size))
        throw Error(std::string(invalid));
    return result;
}
Bytes encodeWide(std::wstring_view value, UINT page) {
    if (value.empty()) return {};
    if (page==1200 || page==1201) {
        Bytes out(reinterpret_cast<const char*>(value.data()),value.size()*2);
        if (page==1201) for (size_t i=0;i<out.size();i+=2) std::swap(out[i],out[i+1]);
        return out;
    }
    const auto flags=page==950?WC_NO_BEST_FIT_CHARS:0;
    int size=WideCharToMultiByte(page,flags,value.data(),(int)value.size(),nullptr,0,nullptr,nullptr);
    if (!size) throw Error(std::string(notWritable));
    Bytes result(size,0);
    if (!WideCharToMultiByte(page,flags,value.data(),(int)value.size(),result.data(),size,nullptr,nullptr))
        throw Error(std::string(notWritable));
    return result;
}
std::vector<std::string_view> lines(std::string_view value) {
    std::vector<std::string_view> result;
    for (size_t pos=0;;) {
        auto end=value.find('\n',pos);
        result.push_back(value.substr(pos,end-pos));
        if (end==value.npos) break;
        pos=end+1;
    }
    return result;
}
// Bounded Myers edit path. Each row stores the furthest source line on each
// reachable diagonal. Backtracking recovers the unchanged lines in a mixed-EOL file.
std::vector<std::pair<int,int>> matches(const std::vector<std::string_view>& a,
                                        const std::vector<std::string_view>& b) {
    const int m=(int)a.size(), n=(int)b.size();
    std::vector<std::vector<int>> history;
    const auto deadline=std::chrono::steady_clock::now()+400ms;
    auto step = [&](int d,int j) {
        const auto& prev=history[d-1];
        return (j==0 || (j<d && prev[j-1]<prev[j])) ? j : j-1;
    };
    for (int d=0;d<=std::min(m+n,4000) && std::chrono::steady_clock::now()<deadline;++d) {
        auto& row=history.emplace_back(d+1);
        for (int j=0;j<=d;++j) {
            int x=0;
            if (d) {
                const auto p=step(d,j);
                x=history[d-1][p]+(p!=j);
            }
            int y=x-(2*j-d);
            while (x<m && y<n && a[x]==b[y]) { ++x; ++y; }
            row[j]=x;
            if (x<m || y<n) continue;
            std::vector<std::pair<int,int>> pairs;
            for (int depth=d;depth>0;--depth) {
                const auto p=step(depth,j);
                const int px=history[depth-1][p],py=px-(2*p-depth+1);
                while (x>px && y>py) pairs.emplace_back(--x,--y);
                x=px; y=py; j=p;
            }
            while (x>0 && y>0) pairs.emplace_back(--x,--y);
            std::reverse(pairs.begin(),pairs.end());
            pairs.emplace_back(m,n);
            return pairs;
        }
    }
    throw Error("修改范围较大，无法安全保留混合换行。请另存为 UTF-8 副本。");
}
std::string restore(const Text& base, std::string_view text, bool fallback) {
    constexpr std::string_view ends[] = {"\r\n","\n","\r"};
    auto defaultEnd=ends[(int)base.ending];
    std::string result;
    result.reserve(text.size());
    if (!base.mixed.empty()) {
        auto before=lines(base.body),after=lines(text);
        std::vector<std::pair<int,int>> aligned;
        try { aligned=matches(before,after); }
        catch (const Error&) { if (!fallback) throw; }
        if (!aligned.empty()) {
            int old=0, next=0;
            for (auto [i,j]:aligned) {
                for (;next<=j && next<(int)after.size();++next) {
                    result+=after[next];
                    if (next+1==(int)after.size()) return result;
                    int original = next==j ? i : (old<i ? old++ : -1);
                    result+=original>=0 && original<(int)base.mixed.size() ? ends[(int)base.mixed[original]] : defaultEnd;
                }
                old=i+1;
            }
            return result;
        }
    }
    if (base.ending==Eol::LF) return std::string(text);
    for (char ch:text) { if (ch=='\n') result+=defaultEnd; else result+=ch; }
    return result;
}
} // namespace

Text decode(std::string_view data, std::string encoding) {
    Text text;
    if (!encoding.empty() && !codecs.contains(encoding)) throw Error("不支持这种字符编码。");
    for (const auto& [key, codec]:codecs) {
        if (!codec.bom.empty() && data.starts_with(codec.bom)) {
            encoding=key;
            text.bom=codec.bom;
            data.remove_prefix(codec.bom.size());
            break;
        }
    }
    if (encoding.empty()) {
        encoding=data.empty() || MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,data.data(),(int)data.size(),nullptr,0)
                   ? "utf8" : "gb18030";
    }
    text.encoding=encoding;
    auto page=codecs.at(encoding).page;
    auto unicode=decodeWide(data,page);
    if (unicode.find(L'\0')!=unicode.npos || (page!=CP_UTF8 && encodeWide(unicode,page)!=data))
        throw Error(std::string(invalid));
    auto raw=utf8(unicode);
    text.body.reserve(raw.size());
    int counts[3]{};
    std::vector<Eol> order;
    for (size_t i=0;i<raw.size();++i) {
        char ch=raw[i];
        if (ch!='\r' && ch!='\n') { text.body+=ch; continue; }
        auto ending=ch=='\r'?Eol::CR:Eol::LF;
        if (ch=='\r' && i+1<raw.size() && raw[i+1]=='\n') { ++i; ending=Eol::CRLF; }
        if (!counts[(int)ending]++) order.push_back(ending);
        text.mixed.push_back(ending);
        text.body+='\n';
    }
    if (!order.empty()) {
        text.ending=order[0];
        for (auto e:order) if (counts[(int)e]>counts[(int)text.ending]) text.ending=e;
    }
    if (order.size()<=1) text.mixed={};
    return text;
}
std::string Text::label() const {
    return std::string(codecs.at(encoding).label)+(encoding=="utf8" && !bom.empty()?" BOM":"");
}
std::string Text::lineLabel() const {
    return !mixed.empty()?"混合":ending==Eol::CRLF?"CRLF":ending==Eol::CR?"CR":"LF";
}
Bytes Text::encode(std::string_view value, bool asUtf8) const {
    auto raw=restore(*this,value,asUtf8);
    if (raw.find('\0')!=raw.npos) throw Error("不能把空字符写入文稿。");
    if (asUtf8 || encoding=="utf8") return asUtf8 ? raw : bom+raw;
    auto page=codecs.at(encoding).page;
    auto unicode=wide(raw);
    auto data=encodeWide(unicode,page);
    if (decodeWide(data,page)!=unicode) throw Error(std::string(notWritable));
    return bom+data;
}
Document Document::open(const Path& file, const std::string& encoding) {
    Document d;
    d.file=fs::absolute(file).lexically_normal();
    if (!fs::is_regular_file(d.file)) throw Error("找不到文稿 “"+utf8(file.filename().wstring())+"”。");
    d.bytes=readFile(d.file);
    d.base=decode(d.bytes,encoding);
    return d;
}
Document Document::untitled(std::string text, std::string label, bool recovered) {
    Document d;
    d.label=std::move(label);
    d.recovery=d.dirty=recovered;
    d.base.body=decode(text,"utf8").body;
    d.bytes=d.base.encode(d.base.body);
    return d;
}
bool Document::changedOnDisk() const {
    if (file.empty()) return false;
    if (!fs::exists(file) || fs::file_size(file)!=bytes.size()) return true;
    return readFile(file)!=bytes;
}
std::string Document::name() const {
    return !file.empty()?utf8(file.filename().wstring()):label.empty()?"未命名":label;
}
Json Document::info() const {
    return {{"id",key},{"path",file.empty()?Json(nullptr):Json(pathString(file))},{"name",name()},
            {"encoding",base.label()},{"eol",base.lineLabel()},{"recovery",recovery}};
}
void Document::save(const std::string& expected, std::string_view text, const Path& dest, bool force, bool asUtf8,
                    const Destination* chosen) {
    if (expected!=key) throw Error("文稿已切换，已停止保存。");
    if (dest.empty()) throw Error("请先选择保存位置。");
    const Destination target=chosen?*chosen:Destination(dest);
    if (target.path!=dest) throw Error("文件名已更改，请重新保存。");
    const bool same=samePath(file,dest);
    auto guard=[&] {
        if (same && !force && changedOnDisk()) throw Error("文件已被其他程序修改或移走，请重新保存或另存为。");
    };
    guard();
    auto data=text==base.body && !asUtf8 ? bytes : base.encode(text,asUtf8);
    auto next=decode(data,asUtf8?"utf8":base.encoding);
    if (text!=next.body) throw Error("编码转换将改变正文，已停止保存。");
    if (!same || force || data!=bytes) target.write(data,guard);
    file=fs::absolute(dest).lexically_normal();
    bytes=std::move(data);
    base=std::move(next);
    dirty=recovery=false;
}
} // namespace studio
