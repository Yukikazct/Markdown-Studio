#include "common.h"
#include <bcrypt.h>
#include <wincrypt.h>
#include <cwctype>

namespace studio {
std::wstring wide(std::string_view v) {
    if (v.empty()) return {};
    if (v.size() > INT_MAX) throw Error("文本太长。");
    int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, v.data(), (int)v.size(), nullptr, 0);
    if (!size) throw Error("不是有效的 UTF-8 文本。");
    std::wstring result(size, 0);
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, v.data(), (int)v.size(), result.data(), size);
    return result;
}
std::string utf8(std::wstring_view v) {
    if (v.empty()) return {};
    if (v.size() > INT_MAX) throw Error("文本太长。");
    int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, v.data(), (int)v.size(), nullptr, 0, nullptr, nullptr);
    if (!size) throw Error("不是有效的 Unicode 文本。");
    std::string result(size, 0);
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, v.data(), (int)v.size(), result.data(), size, nullptr, nullptr);
    return result;
}
std::wstring lower(std::wstring value) {
    if (!value.empty()) CharLowerBuffW(value.data(), (DWORD)value.size());
    return value;
}
std::wstring trim(std::wstring_view v) {
    while (!v.empty() && iswspace(v.front())) v.remove_prefix(1);
    while (!v.empty() && iswspace(v.back())) v.remove_suffix(1);
    return std::wstring(v);
}
std::string pathString(const Path& p) { return utf8(p.generic_wstring()); }
Path pathOf(const Json& v) {
    if (!v.is_string()) return {};
    auto p = wide(v.get_ref<const std::string&>());
    if (p.find(L'\0') != p.npos) throw Error("无效的路径。");
    return Path(p).make_preferred();
}
std::string id() {
    GUID guid{};
    check(CoCreateGuid(&guid));
    wchar_t buffer[40]{};
    StringFromGUID2(guid, buffer, 40);
    return utf8(lower(std::wstring(buffer+1,36)));
}
std::string sha256(std::string_view value) {
    BYTE hash[32]{};
    if (BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, (PUCHAR)value.data(), (ULONG)value.size(), hash, 32) < 0)
        throw Error("无法标识文稿。");
    std::string result;
    constexpr char digits[] = "0123456789abcdef";
    for (auto b : hash) { result += digits[b >> 4]; result += digits[b & 15]; }
    return result;
}
std::string base64(std::string_view value) {
    constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF;
    DWORD count = 0;
    if (!CryptBinaryToStringA((BYTE*)value.data(), (DWORD)value.size(), flags, nullptr, &count)) fail("无法编码图像");
    std::string out(count, 0);
    if (!CryptBinaryToStringA((BYTE*)value.data(), (DWORD)value.size(), flags, out.data(), &count)) fail("无法编码图像");
    out.resize(count);
    return out;
}
Bytes fromBase64(std::string_view value) {
    DWORD count = 0;
    if (value.empty() || !CryptStringToBinaryA(value.data(),(DWORD)value.size(),CRYPT_STRING_BASE64,nullptr,&count,nullptr,nullptr))
        throw Error("图像数据无效。");
    Bytes bytes(count, 0);
    if (!CryptStringToBinaryA(value.data(),(DWORD)value.size(),CRYPT_STRING_BASE64,(BYTE*)bytes.data(),&count,nullptr,nullptr))
        fail("无法解码图像");
    return bytes;
}
int64_t now() {
    using namespace std::chrono;
    return duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count();
}
std::string systemMessage(DWORD code) {
    wchar_t buf[1024]{};
    if (FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM|FORMAT_MESSAGE_IGNORE_INSERTS, nullptr,code,0,buf,1024,nullptr))
        return utf8(trim(buf));
    return "Windows 错误 "+std::to_string(code);
}
void fail(std::string_view operation, DWORD code) { throw Error(std::string(operation)+"。"+systemMessage(code)); }
void check(HRESULT result, std::string_view message) {
    if (FAILED(result)) fail(message, (DWORD)result);
}
std::string reason(const std::exception& e) {
    if (auto err = dynamic_cast<const fs::filesystem_error*>(&e))
        return "文件操作失败。"+systemMessage(err->code().value());
    try { return utf8(wide(e.what())); } catch (...) { return "操作未完成，请重试。"; }
}
Path knownFolder(REFKNOWNFOLDERID which) {
    ComString path;
    check(SHGetKnownFolderPath(which, KF_FLAG_DEFAULT, nullptr,&path.value));
    return path.str();
}
std::string_view resource(int number) {
    const auto info = FindResourceW(nullptr, MAKEINTRESOURCEW(number), RT_RCDATA);
    if (!info) throw Error("缺少应用资源。");
    const auto data = LoadResource(nullptr, info);
    return {static_cast<const char*>(LockResource(data)),SizeofResource(nullptr,info)};
}
Path actual(const Path& file) {
    if (file.empty()) return {};
    return fs::weakly_canonical(fs::absolute(file)).make_preferred();
}
bool samePath(const Path& a, const Path& b) {
    if (a.empty() || b.empty()) return false;
    std::error_code ec;
    if (fs::equivalent(a,b,ec)) return true;
    return CompareStringOrdinal(actual(a).c_str(),-1,actual(b).c_str(),-1,TRUE)==CSTR_EQUAL;
}
bool inside(const Path& root, const Path& target) {
    if (root.empty() || target.empty()) return false;
    const auto base = actual(root), path = actual(target);
    auto part = path.begin();
    for (const auto& component : base) {
        if (component.empty()) continue;
        if (part==path.end() || CompareStringOrdinal(component.c_str(),-1,part->c_str(),-1,TRUE)!=CSTR_EQUAL) return false;
        ++part;
    }
    return true;
}
bool reparse(const Path& file) {
    auto flags = GetFileAttributesW(file.c_str());
    return flags != INVALID_FILE_ATTRIBUTES && (flags & FILE_ATTRIBUTE_REPARSE_POINT);
}
Bytes readAll(HANDLE h, size_t limit) {
    LARGE_INTEGER size{};
    if (!GetFileSizeEx(h,&size)) fail("无法读取文件大小");
    if (size.QuadPart < 0 || (uint64_t)size.QuadPart > limit) throw Error("文件太大，未载入。");
    Bytes bytes((size_t)size.QuadPart,0);
    for (size_t at=0; at<bytes.size();) {
        DWORD n = 0;
        if (!ReadFile(h,bytes.data()+at,(DWORD)std::min(bytes.size()-at,4*MiB),&n,nullptr)) fail("文件读取失败");
        if (!n) throw Error("读取期间文件发生变化。");
        at+=n;
    }
    return bytes;
}
Bytes readFile(const Path& file, size_t limit) {
    Handle h(CreateFileW(file.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
                         nullptr,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,nullptr));
    if (!h || GetFileType(h.value)!=FILE_TYPE_DISK) fail("无法读取“"+utf8(file.filename().wstring())+"”");
    return readAll(h.value,limit);
}

Destination::Destination(const Path& file):path(file),resolved(actual(file)) {
    if (file.empty()) return;
    Handle handle(CreateFileW(resolved.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
        nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
    if (!handle) {
        if (GetLastError()==ERROR_FILE_NOT_FOUND) return;
        fail("无法确认目标文件状态");
    }
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(handle.value,&info)) fail("无法检查目标文件");
    revision={{info.dwVolumeSerialNumber,info.nFileIndexHigh,info.nFileIndexLow,
        info.ftLastWriteTime.dwHighDateTime,info.ftLastWriteTime.dwLowDateTime,info.nFileSizeHigh,info.nFileSizeLow}};
}
void Destination::verify() const {
    const Destination next(path);
    if (resolved!=next.resolved || revision!=next.revision)
        throw Error("操作期间目标文件已更改。为保留外部修改，请重新选择文件名。");
}
void Destination::write(std::string_view bytes, const std::function<void()>& extraCheck) const {
    if (path.empty()) throw Error("请先选择保存位置。");
    atomicWrite(resolved,bytes,revision.has_value(),[&] {
        if (extraCheck) extraCheck();
        verify();
    });
}
// Stage and flush in the destination directory. Never truncate a user's original on failure.
void atomicWrite(const Path& file, std::string_view bytes, bool replace, const std::function<void()>& beforeCommit) {
    const auto dest = actual(file);
    if (dest.empty()) throw Error("请选择文件名。");
    if (fs::exists(dest) && (!fs::is_regular_file(dest) || !replace)) throw Error("目标已存在，无法写入。");
    const Path temp = dest.parent_path()/(".studio-"+id()+".tmp");
    Handle h(CreateFileW(temp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
    if (!h) fail("无法在此目录创建临时文件");
    Finally cleanup{[&]{ h.reset(); DeleteFileW(temp.c_str()); }};
    for (size_t at=0; at<bytes.size();) {
        DWORD n = 0;
        if (!WriteFile(h.value,bytes.data()+at,(DWORD)std::min(bytes.size()-at,4*MiB),&n,nullptr) || !n) fail("写入失败");
        at+=n;
    }
    if (!FlushFileBuffers(h.value)) fail("无法写入磁盘");
    h.reset();
    if (beforeCommit) beforeCommit();
    if (replace && fs::exists(dest)) {
        if (GetFileAttributesW(dest.c_str()) & FILE_ATTRIBUTE_READONLY) throw Error("文件为只读，请另存为新文件。");
        if (ReplaceFileW(dest.c_str(),temp.c_str(),nullptr,0,nullptr,nullptr)) return;
        const auto status = GetLastError();
        if (status!=ERROR_NOT_SUPPORTED && status!=ERROR_INVALID_FUNCTION) fail("无法安全替换原文件",status);
        if (!MoveFileExW(temp.c_str(),dest.c_str(),MOVEFILE_WRITE_THROUGH|MOVEFILE_REPLACE_EXISTING)) fail("无法替换原文件");
    } else if (!MoveFileExW(temp.c_str(),dest.c_str(),MOVEFILE_WRITE_THROUGH)) fail("无法写入新文件");
}
std::string safeFilename(std::string_view title) {
    auto name = trim(wide(title));
    for (auto& c:name) if (c<32 || wcschr(L"\\/:*?\"<>|", c)) c=L'-';
    if (name.size()>90) {
        name.resize(90);
        if (IS_HIGH_SURROGATE(name.back())) name.pop_back();
    }
    while (!name.empty() && (name.back()=='.' || name.back()==' ')) name.pop_back();
    if (name.empty() || name.front()==L'.') name=L"未命名";
    if (PathIsFileSpecW(name.c_str())) {
        auto stem=lower(name.substr(0,name.find('.')));
        if (stem==L"con" || stem==L"aux" || stem==L"prn" || stem==L"nul" ||
            (stem.size()==4 && (stem.starts_with(L"com")||stem.starts_with(L"lpt")) && iswdigit(stem[3]))) name=L"_"+name;
    }
    return utf8(name);
}
} // namespace studio
