// Linked only by StudioIntegration. The release EXE always uses the Windows dialogs.
#include "studio.h"

namespace studio {
void nativeRoundTrip(const Path& dir);
void captureHeader(const Path& file);
namespace {
Path scratch() {
    if (!app || !app->isolated || !fs::exists(app->store.folder/"test-only")) throw Error("Missing isolated test directory.");
    return app->store.folder;
}
}
void alert(HWND, const std::string& text) {
    try { atomicWrite(scratch()/"alert.txt",text); } catch (...) {}
}
int ask(HWND, const std::string& title, const std::string&, const std::vector<std::wstring>& buttons, int, int cancel) {
    auto decision=scratch()/"answer.txt";
    atomicWrite(scratch()/"question.txt",title);
    if (!fs::exists(decision)) return cancel;
    auto choice=std::stoi(readFile(decision,128));
    fs::remove(decision);
    return choice>=0 && choice<(int)buttons.size()?choice:cancel;
}
std::vector<Path> pickFiles(HWND, bool folder, bool images) {
    auto action=scratch()/"command.json";
    if (fs::exists(action)) {
        auto cmd=Json::parse(readFile(action,4096));
        fs::remove(action);
        auto name=cmd.at("key").get<std::string>();
        if (name=="testNative") nativeRoundTrip(scratch());
        else if (name=="captureHeader") captureHeader(scratch()/"header.bmp");
        else app->current()->invoke({name,cmd["value"]});
        return {};
    }
    auto dir=scratch()/L"示例";
    return {folder?dir:images?dir/L"正态分布.svg":dir/L"读懂正态分布.md"};
}
Path chooseSave(HWND, const Path&, const std::string& type) {
    auto dir=scratch()/"exports";
    fs::create_directories(dir);
    return dir/(L"导出 测试."+wide(type));
}
} // namespace studio
