#pragma once
#include "common.h"
#include "document.h"
#include "storage.h"
#include "library.h"
#include "images.h"
#include "preview.h"
#include <commctrl.h>
#include <commdlg.h>
#include <WebView2.h>

namespace studio {
struct Frame;
struct Tab;
class PlainEditor;
class ExportJob;
using FramePtr = std::shared_ptr<Frame>;
using TabPtr = std::shared_ptr<Tab>;
using Task = std::function<void()>;
using Snapshot = std::function<void(Json)>;
constexpr auto AppName = L"Markdown Studio";
constexpr auto FrameClass = L"MarkdownStudio.NativeFrame";
constexpr auto Origin = L"https://mdstudio.invalid/";
constexpr auto EntryUrl = L"https://mdstudio.invalid/index.html";
constexpr UINT_PTR DraftTimer = 0x4D530001, SaveTimer = 0x4D530002, ExportTimer = 14, LoadTimer = 15;
constexpr UINT_PTR PreviewTimer = 0x4D530003;
constexpr int ResourceManual = 110, ResourceExample = 111, ResourceGraph = 112, ResourceLicense = 113, ResourceNotices = 114;
constexpr int ResourceNativeManual = 115, ResourceTemplates = 116, ResourceCourseExample = 117;

struct Command {
    std::string name;
    Json value = nullptr;
};
struct App {
    Storage store;
    HWND dispatcher = nullptr;
    bool isolated=false, nativeOnly=false, systemDark=false, hidden=false;
    ComPtr<ICoreWebView2Environment> environment;
    std::vector<FramePtr> windows;
    std::deque<Path> closed;
    std::weak_ptr<Frame> last;
    std::vector<Path> startup;
    bool launched=false;
    explicit App(Path profile):store(std::move(profile)) {}
    void start();
    void launch(bool fallback, HRESULT reason=S_OK);
    FramePtr newWindow(bool plain);
    FramePtr current() const;
    std::vector<TabPtr> tabs() const;
    TabPtr find(const Path& file, const Tab* except = nullptr) const;
    std::set<std::string> active() const;
    void files(const std::vector<Path>& files);
    void open(FramePtr frame, const Path& file, const std::string& encoding = {}, Path root = {},
              int line = 0, std::string anchor = {});
    void example(FramePtr frame);
    Document manual(bool native=false) const;
    void remember(const Path& file);
    void updateTheme();
    void preferences(Tab& owner, const Json& data);
    void refresh();
    std::string theme() const;
};
extern App* app;
void post(Task task);
void background(std::function<Json()> work, std::function<void(Json,std::string)> complete);
bool windowsDark();
bool isDark(std::string_view theme);
void alert(HWND owner, const std::string& text);
int ask(HWND owner, const std::string& title, const std::string& detail,
        const std::vector<std::wstring>& buttons, int defaultIndex=0, int cancelIndex=0);
std::vector<Path> pickFiles(HWND owner, bool folder=false, bool images=false);
Path chooseSave(HWND owner, const Path& suggested, const std::string& type="md");
void setClipboard(HWND owner, const std::string& text);
std::string getClipboard(HWND owner);
void showInFolder(const Path& file);
void recycle(HWND owner, const Path& file);
void openUrl(HWND owner, std::string_view url);
void showAbout(HWND owner);
std::string exportTitle(const std::string& type);
Path suggestedName(const Document& doc, const Path& root, const std::string& text, bool asUtf8);
LRESULT CALLBACK windowProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);

struct Hit {
    RECT bounds;
    std::string action;
    int index=-1;
    std::wstring tip;
};
struct Frame : std::enable_shared_from_this<Frame> {
    HWND hwnd=nullptr, tooltip=nullptr;
    std::vector<TabPtr> tabs;
    TabPtr active;
    bool plain=false, closing=false, fullscreen=false, tracking=false;
    int dpi=96, hover=-1, pressed=-1, firstTab=0;
    bool appActive=true;
    std::wstring tip;
    std::vector<Hit> hits;
    WINDOWPLACEMENT placement{sizeof(WINDOWPLACEMENT)};
    DWORD style=0;
    void create();
    void show();
    TabPtr add(Document doc, Path root={}, bool welcome=false, int line=0, std::string anchor={});
    void select(TabPtr tab, bool bring=true);
    void close(TabPtr only = nullptr);
    void confirm(std::shared_ptr<std::deque<TabPtr>> pending, TabPtr only);
    void forget(const TabPtr& tab);
    bool shortcut(UINT key, bool ctrl, bool shift, bool alt);
    void invoke(Command command);
    void toggleFullscreen();
    void refresh();
    void layout();
    void paint();
    void drawHeader(HDC dc);
    void themeChanged();
    void rememberBounds();
    void resizeViews();
    int units(int dip) const { return MulDiv(dip,dpi,96); }
    int barHeight() const { return fullscreen?0:units(82); }
    RECT area() const;
    int hit(POINT pt) const;
    void click(const Hit& target);
    void track(int index);
    void popup(std::string name, POINT point, int index=-1, Json info=nullptr);
    void drop(const std::vector<Path>& paths);
    void searchEvent(LPARAM param);
    LRESULT process(UINT msg, WPARAM wParam, LPARAM lParam);
};

struct Tab : std::enable_shared_from_this<Tab> {
    std::weak_ptr<Frame> parent;
    Document doc;
    Handle draftLease, recoveryLease;
    Path lastExport;
    Path root;
    bool ready=false, welcome=false, busy=false, modal=false, field=false, side=true, dead=false;
    int startLine=0;
    int64_t lastVersion=0;
    std::string anchor, mode="writing", loadedKey;
    std::vector<Command> queued;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    std::shared_ptr<PlainEditor> plain;
    std::shared_ptr<ExportJob> exporting;
    ULONGLONG exportDeadline=0, loadDeadline=0;
    std::shared_ptr<std::atomic_bool> searchStop;
    bool navStarted=false;
    HWND owner() const;
    bool active() const;
    void initialize();
    void dispose();
    void startBrowser();
    void attach(ICoreWebView2Controller* browser);
    void fallback(std::string message);
    void position();
    void focus();
    void setDocument(Document next, Path newRoot = {}, int line=0, std::string jump={});
    Json payload() const;
    void send(std::string action, Json value=nullptr);
    void notice(std::string message);
    void reply(int seq, Json value=nullptr, const std::string& error={});
    void snapshot(Snapshot action);
    void receive(Json msg, std::vector<Path> drops);
    Json request(const std::string& name, const Json& value);
    void dirty(bool status);
    void saveDraft(const std::string& text);
    Json save(const Json& data);
    bool confirmSave(const Json& data);
    void reopen(const std::string& encoding, bool reload=false);
    void organizeEntry(const Json& value);
    Json drop(const std::vector<Path>& files);
    void link(const std::string& href);
    void folder(const Path& path);
    void exportFile(int seq, Json data);
    void checkExport();
};

class PlainEditor {
public:
    explicit PlainEditor(const TabPtr& owner):tab(owner) {}
    ~PlainEditor();
    void create();
    void load();
    void theme();
    void position();
    void focus();
    Json snapshot() const;
    void changed();
    void tick(UINT_PTR timer);
    void command(const Command& action);
    void findEvent(LPARAM event);
    void status();
    bool isDialog(MSG& message) const;
    HWND editor=nullptr, reader=nullptr;
    void syncScroll(HWND origin);
    bool wraps() const {return wrap;}
    static bool supports(std::string_view action);
private:
    std::weak_ptr<Tab> tab;
    HWND footer=nullptr,findWindow=nullptr;
    HFONT font=nullptr,statusFont=nullptr;
    int size=16;
    bool setting=false,wrap=true,stale=true,syncing=false;
    int previewWidth=0;
    std::vector<Chapter> chapters;
    void showMode(std::string mode);
    void updatePreview();
    void headingMenu();
    void formatSelection(const Command& command);
    FINDREPLACEW find{};
    std::array<wchar_t,1024> query{},replacement{};
    void findDialog(bool replace);
    void findNext(bool backwards);
    std::string text() const;
    void replace(std::wstring_view value);
    void applyFont();
};
extern UINT findMessage;
void secureView(ICoreWebView2* view, bool editor);
void respond(ICoreWebView2WebResourceRequestedEventArgs* args, std::string_view data,
             std::string_view type, int status=200);
void block(ICoreWebView2WebResourceRequestedEventArgs* args);
} // namespace studio
