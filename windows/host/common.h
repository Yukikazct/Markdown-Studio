#pragma once

#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wrl.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <deque>
#include <filesystem>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <utility>
#include <vector>
#include <nlohmann/json.hpp>

namespace studio {
namespace fs = std::filesystem;
using Path = fs::path;
using Json = nlohmann::json;
using Bytes = std::string;
using Error = std::runtime_error;
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::Callback;
using namespace std::literals;
constexpr size_t MiB = 1024 * 1024;

struct Handle {
    HANDLE value = INVALID_HANDLE_VALUE;
    explicit Handle(HANDLE h = INVALID_HANDLE_VALUE) : value(h) {}
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    ~Handle() { reset(); }
    explicit operator bool() const { return value && value != INVALID_HANDLE_VALUE; }
    void reset(HANDLE h = INVALID_HANDLE_VALUE) {
        if (*this) CloseHandle(value);
        value = h;
    }
};

struct ComString {
    LPWSTR value = nullptr;
    ComString() = default;
    ComString(const ComString&) = delete;
    ComString& operator=(const ComString&) = delete;
    ~ComString() { CoTaskMemFree(value); }
    std::wstring str() const { return value ? value : L""; }
};

struct Finally {
    std::function<void()> run;
    ~Finally() { if (run) run(); }
};

std::string utf8(std::wstring_view value);
std::wstring wide(std::string_view value);
std::wstring lower(std::wstring value);
std::wstring trim(std::wstring_view value);
std::string pathString(const Path& file);
Path pathOf(const Json& value);
std::string id();
std::string sha256(std::string_view value);
std::string base64(std::string_view value);
Bytes fromBase64(std::string_view value);
int64_t now();
std::string systemMessage(DWORD code);
[[noreturn]] void fail(std::string_view operation, DWORD code = GetLastError());
void check(HRESULT result, std::string_view message = "Windows 操作失败");
std::string reason(const std::exception& e);
Path knownFolder(REFKNOWNFOLDERID which);
std::string_view resource(int number);
Path actual(const Path& file);
bool samePath(const Path& a, const Path& b);
bool inside(const Path& root, const Path& target);
bool reparse(const Path& file);
Bytes readAll(HANDLE file, size_t limit);
Bytes readFile(const Path& file, size_t limit = 256*MiB);
// Capture the user's chosen target before rendering, copying images or showing
// another prompt. A changed, moved or newly created target cancels the write.
struct Destination {
    Path path, resolved;
    std::optional<std::array<DWORD,7>> revision;
    explicit Destination(const Path& file);
    void verify() const;
    void write(std::string_view bytes, const std::function<void()>& extraCheck = {}) const;
};
void atomicWrite(const Path& file, std::string_view bytes, bool replace = true,
                 const std::function<void()>& beforeCommit = {});
std::string safeFilename(std::string_view title);
Bytes submissionZip(std::string_view name, std::string_view docx, std::string_view pdf);
} // namespace studio
