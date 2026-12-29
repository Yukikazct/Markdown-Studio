#include "studio.h"
#include <gdiplus.h>

namespace studio {
namespace {
struct Palette {
    COLORREF title, surface, ink, subdued, accent, line, hover, tint;
};
Palette colors(const std::string& name) {
    if (name=="dark") return {RGB(28,30,33),RGB(36,38,41),RGB(236,237,240),RGB(184,189,197),RGB(130,193,241),
                              RGB(61,64,68),RGB(56,59,64),RGB(39,70,95)};
    if (name=="blue") return {RGB(20,29,41),RGB(31,41,54),RGB(227,234,242),RGB(162,178,198),RGB(142,202,249),
                              RGB(53,66,85),RGB(47,61,78),RGB(45,73,103)};
    if (name=="paper") return {RGB(237,232,220),RGB(251,248,240),RGB(67,62,53),RGB(116,104,86),RGB(150,89,50),
                               RGB(226,219,203),RGB(235,229,215),RGB(244,229,209)};
    return {RGB(235,239,244),RGB(255,255,255),RGB(28,35,43),RGB(82,94,108),RGB(0,103,184),
            RGB(226,230,235),RGB(235,239,244),RGB(226,240,252)};
}
struct Canvas {
    HDC dc;
    int dpi;
    HFONT regular, strong, glyph, caption, label;
    HFONT make(const wchar_t* face, int pixels, int weight) const {
        return CreateFontW(-MulDiv(pixels,dpi,96),0,0,0,weight,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
                           OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,DEFAULT_PITCH,face);
    }
    Canvas(HDC target,int resolution):dc(target),dpi(resolution) {
        regular=make(L"Microsoft YaHei UI",13,FW_NORMAL);
        strong=make(L"Microsoft YaHei UI",13,FW_MEDIUM);
        glyph=make(L"Segoe MDL2 Assets",15,FW_NORMAL);
        caption=make(L"Segoe MDL2 Assets",10,FW_NORMAL);
        label=make(L"Segoe UI",13,FW_NORMAL);
        SetBkMode(dc,TRANSPARENT);
    }
    ~Canvas(){ for (auto f:{regular,strong,glyph,caption,label}) DeleteObject(f); }
    void fill(RECT r, COLORREF color) const {
        HBRUSH b=CreateSolidBrush(color);
        FillRect(dc,&r,b);DeleteObject(b);
    }
    void round(RECT r, COLORREF color, int radius) const {
        if (r.right<=r.left || r.bottom<=r.top) return;
        Gdiplus::Graphics graphics(dc);
        graphics.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        graphics.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHalf);
        Gdiplus::SolidBrush brush(Gdiplus::Color(255,GetRValue(color),GetGValue(color),GetBValue(color)));
        Gdiplus::GraphicsPath path;
        int d=std::min<int>({2*radius,(int)(r.right-r.left),(int)(r.bottom-r.top)});
        path.AddArc((int)r.left,(int)r.top,d,d,180,90);
        path.AddArc((int)r.right-d,(int)r.top,d,d,270,90);
        path.AddArc((int)r.right-d,(int)r.bottom-d,d,d,0,90);
        path.AddArc((int)r.left,(int)r.bottom-d,d,d,90,90);
        path.CloseFigure();
        graphics.FillPath(&brush,&path);
    }
    void text(const std::wstring& s,RECT area,COLORREF color,HFONT font,bool left=false) const {
        auto before=SelectObject(dc,font);
        SetTextColor(dc,color);
        DrawTextW(dc,s.c_str(),(int)s.size(),&area,DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX|DT_END_ELLIPSIS|(left?DT_LEFT:DT_CENTER));
        SelectObject(dc,before);
    }
    void folder(RECT area,COLORREF color) const {
        Gdiplus::Graphics graphics(dc);
        graphics.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        const float scale=dpi/96.0f;
        graphics.TranslateTransform((area.left+area.right)/2.f-8*scale,(area.top+area.bottom)/2.f-8*scale);
        graphics.ScaleTransform(scale,scale);
        Gdiplus::Pen pen(Gdiplus::Color(255,GetRValue(color),GetGValue(color),GetBValue(color)),1.05f);
        pen.SetLineJoin(Gdiplus::LineJoinRound);
        const Gdiplus::PointF border[]={{1,13.5f},{1,2.5f},{6,2.5f},{7.75f,4.25f},{13,4.25f},{13,7}};
        const Gdiplus::PointF cover[]={{1,13.5f},{3,7},{15,7},{13,13.5f},{1,13.5f}};
        graphics.DrawLines(&pen,border,6);
        graphics.DrawLines(&pen,cover,5);
    }
};
const std::map<std::string,std::wstring> icons{
    {"minimize",L"\xE921"},{"maximize",L"\xE922"},{"closeWindow",L"\xE8BB"},{"closeTab",L"\xE8BB"},
    {"newTab",L"\xE710"},{"tabs",L"\xE70D"},{"sidebar",L"\xE8A0"},{"open",L"\xE838"},
    {"save",L"\xE74E"},{"find",L"\xE721"},{"settings",L"\xE713"},{"exportMenu",L"\xE896"},
    {"more",L"\xE712"},{"wrap",L"\xE8E4"},{"chapters",L"\xE8FD"}
};
const std::vector<std::pair<std::string,std::wstring>> menuNames{
    {"file",L"文件"},{"edit",L"编辑"},{"paragraph",L"段落"},{"format",L"格式"},{"view",L"视图"},{"theme",L"主题"},{"help",L"帮助"}
};
const std::vector<std::pair<std::string,std::wstring>> modes{
    {"writing",L"写作"},{"source",L"源码"},{"preview",L"阅读"},{"split",L"分栏"}
};
} // namespace

void Frame::layout() {
    hits.clear();
    if (!hwnd || fullscreen) return;
    RECT r{};GetClientRect(hwnd,&r);
    const int width=r.right, title=units(42);
    if (!width) return;
    auto add=[&](RECT rect, std::string action, std::wstring tipText={}, int index=-1) {
        hits.push_back({rect,std::move(action),index,std::move(tipText)});
    };
    add({0,0,units(42),title},"appIcon",AppName);
    const int cap=units(46);
    add({width-cap*3,0,width-cap*2,title},"minimize",L"最小化");
    add({width-cap*2,0,width-cap,title},"maximize",IsZoomed(hwnd)?L"向下还原":L"最大化");
    add({width-cap,0,width,title},"closeWindow",L"关闭窗口  Alt+F4");
    int x=units(42);
    const int space=std::max(1,width-cap*3-x-units(132));
    const int visible=std::max(1,std::min<int>((int)tabs.size(),space/units(132)));
    const int tabWidth=std::min(units(213),space/visible);
    auto cur=(int)(std::find(tabs.begin(),tabs.end(),active)-tabs.begin());
    firstTab=std::clamp(firstTab,0,std::max(0,(int)tabs.size()-visible));
    if (cur<firstTab) firstTab=cur;
    if (cur>=firstTab+visible) firstTab=cur-visible+1;
    for (int i=firstTab;i<std::min((int)tabs.size(),firstTab+visible);++i) {
        auto& doc=tabs[i]->doc;
        auto desc=doc.file.empty()?wide(doc.name()):doc.file.native();
        if (doc.dirty) desc+=L"  ·  未保存";
        add({x,units(6),x+tabWidth-units(2),title},"tab",desc,i);
        add({x+tabWidth-units(31),units(12),x+tabWidth-units(7),title-units(6)},"closeTab",L"关闭标签页  Ctrl+W",i);
        x+=tabWidth;
    }
    x+=units(4);
    add({x,units(9),x+units(30),units(39)},"newTab",L"新建标签页  Ctrl+T");
    if (visible<(int)tabs.size()) add({x+units(31),units(9),x+units(61),units(39)},"tabs",L"全部标签页");
    if (!active) return;
    const bool native=!!active->plain || plain;
    const int y=units(47), bottom=units(77);
    x=units(10);
    if (!native && !active->welcome) {
        add({x,y,x+units(32),bottom},"sidebar",L"显示或隐藏侧边栏  Ctrl+Shift+L");
        x+=units(40);
    }
    for (int i=0;i<(int)menuNames.size();++i) {
        int w=units(width<units(805)?41:49);
        add({x,y,x+w,bottom},"menu",L"",i);
        x+=w;
    }
    int right=width-units(12);
    auto button=[&](const char* cmd, const wchar_t* text) {
        if (right-units(32)<x+units(7)) return;
        add({right-units(32),y,right,bottom},cmd,text);
        right-=units(35);
    };
    if (!native) {
        if (width>=units(750)) button("settings",L"偏好设置  Ctrl+,");
        if (active->welcome) {button("open",L"打开文稿  Ctrl+O");return;}
        right-=units(8);
        auto step=units(width>=units(885)?54:45);
        for (int i=3;i>=0;--i) {
            add({right-step,y,right,bottom},"mode",modes[i].second+L"模式",i);
            right-=step;
        }
        right-=units(16);
        if (width>=units(898)) {
            add({right-units(107),y,right,bottom},"submitWork",L"排版与提交  Ctrl+Alt+E");
            right-=units(113);
        }
        button("exportMenu",L"导出");
    } else {
        auto step=units(width>=units(760)?54:45);
        for (int i=3;i>=1;--i) {
            add({right-step,y,right,bottom},"mode",modes[i].second+L"模式",i);
            right-=step;
        }
        right-=units(15);
        button("chapters",L"跳到章节  Ctrl+Shift+J");
        button("wrap",L"自动换行  Alt+Z");
    }
    button("find",L"查找  Ctrl+F");
    button("save",L"保存  Ctrl+S");
    button("open",L"打开文稿  Ctrl+O");
    if (hover>=(int)hits.size()) hover=-1;
}
void Frame::paint() {
    PAINTSTRUCT ps{};
    HDC screen=BeginPaint(hwnd,&ps);
    RECT r{};GetClientRect(hwnd,&r);
    const int width=r.right, bar=barHeight();
    const auto color=colors(app->theme());
    if (ps.rcPaint.bottom>bar) {
        auto page=area();
        HBRUSH b=CreateSolidBrush(color.surface);FillRect(screen,&page,b);DeleteObject(b);
        if (active && active->plain && active->mode=="split") {
            RECT divider{width/2,bar,width/2+units(1),r.bottom};
            b=CreateSolidBrush(color.line);FillRect(screen,&divider,b);DeleteObject(b);
        }
        if (active && !active->ready) {
            Canvas c(screen,dpi);
            c.text(L"正在打开文稿…",page,color.subdued,c.regular);
        }
    }
    if (!bar || !width) {EndPaint(hwnd,&ps);return;}
    HDC dc=CreateCompatibleDC(screen);
    HBITMAP buffer=CreateCompatibleBitmap(screen,width,bar);
    auto before=SelectObject(dc,buffer);
    drawHeader(dc);
    BitBlt(screen,0,0,width,bar,dc,0,0,SRCCOPY);
    SelectObject(dc,before);DeleteObject(buffer);DeleteDC(dc);
    EndPaint(hwnd,&ps);
}
void Frame::drawHeader(HDC dc) {
    RECT r{};GetClientRect(hwnd,&r);
    const int width=r.right, bar=barHeight(), title=units(42);
    const auto color=colors(app->theme());
    Canvas c(dc,dpi);
    c.fill({0,0,width,title},color.title);
    c.fill({0,title,width,bar},color.surface);
    c.fill({0,bar-1,width,bar},color.line);
    for (int n=0;n<(int)hits.size();++n) {
        const auto& item=hits[n];
        auto rect=item.bounds;
        auto& action=item.action;
        bool hot=hover==n;
        if (action=="appIcon") {
            int size=units(26);
            auto logo=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(1),IMAGE_ICON,size,size,LR_SHARED);
            DrawIconEx(dc,units(9),units(9),logo,size,size,0,nullptr,DI_NORMAL);
        } else if (action=="tab") {
            auto tab=tabs.at(item.index);
            bool chosen=tab==active;
            if (chosen || hot) {
                auto shape=rect;
                shape.bottom+=units(7);
                c.round(shape,color.surface,units(8));
                if (!chosen) c.fill({rect.left,rect.bottom,rect.right,shape.bottom},color.surface);
            } else if (item.index+1<(int)tabs.size() && tabs[item.index+1]!=active)
                c.fill({rect.right,rect.top+units(9),rect.right+1,rect.bottom-units(9)},color.subdued);
            auto img=rect;img.left+=units(12);img.right=img.left+units(17);
            c.text(tab->welcome && !tab->plain?L"\xE80F":L"\xE8A5",img,chosen?color.accent:color.subdued,c.glyph);
            rect.left=img.right+units(8);rect.right-=units(33);
            c.text(wide(tab->doc.name()),rect,chosen?color.ink:color.subdued,chosen?c.strong:c.regular,true);
        } else if (action=="menu") {
            if (hot) c.round(rect,color.hover,units(5));
            c.text(menuNames.at(item.index).second,rect,color.ink,c.regular);
        } else if (action=="submitWork") {
            c.round(rect,hot?color.hover:color.tint,units(5));
            c.text(L"排版与提交",rect,color.accent,c.strong);
        } else if (action=="mode") {
            auto& [key,name]=modes.at(item.index);
            bool selected=active && active->mode==key;
            if (selected || hot) c.round(rect,selected?color.tint:color.hover,units(5));
            c.text(name,rect,selected?color.accent:color.subdued,selected?c.strong:c.regular);
        } else if (icons.contains(action)) {
            bool selected=(action=="sidebar" && active && active->side) ||
                (action=="wrap" && active && active->plain && active->plain->wraps());
            auto ink=selected?color.accent:color.ink;
            bool sys=action=="minimize" || action=="maximize" || action=="closeWindow";
            if (sys) {
                if (hot) {
                    c.fill(rect,action=="closeWindow"?RGB(196,43,28):color.surface);
                    if (action=="closeWindow") ink=RGB(255,255,255);
                } else if (!appActive) ink=color.subdued;
            } else if (hot || selected) c.round(rect,hot?(rect.top<title?color.line:color.hover):color.tint,units(5));
            if (action=="closeTab" && !hot && tabs.at(item.index)->doc.dirty) {
                InflateRect(&rect,-units(8),-units(8)); c.round(rect,color.accent,units(5));continue;
            }
            if (action=="closeTab" && !hot && tabs.at(item.index)!=active) ink=color.subdued;
            if (action=="open") {c.folder(rect,ink);continue;}
            auto symbol=action=="maximize" && IsZoomed(hwnd)?L"\xE923"s:icons.at(action);
            c.text(symbol,rect,ink,sys || action=="closeTab"?c.caption:c.glyph);
        }
    }
}
int Frame::hit(POINT pt) const {
    for (int i=(int)hits.size()-1;i>=0;--i) if (PtInRect(&hits[i].bounds,pt)) return i;
    return -1;
}
void Frame::track(int index) {
    if (index==hover) return;
    if (hover>=0 && hover<(int)hits.size()) InvalidateRect(hwnd,&hits[hover].bounds,FALSE);
    hover=index;
    tip=hover>=0?hits[hover].tip:L"";
    if (hover>=0) InvalidateRect(hwnd,&hits[hover].bounds,FALSE);
    if (tooltip) SendMessageW(tooltip,TTM_POP,0,0);
}
void Frame::click(const Hit& target) {
    const auto& action=target.action;
    if (closing) return;
    if (action=="closeWindow") {close();return;}
    if (action=="minimize") {ShowWindow(hwnd,SW_MINIMIZE);return;}
    if (action=="maximize") {ShowWindow(hwnd,IsZoomed(hwnd)?SW_RESTORE:SW_MAXIMIZE);return;}
    if (action=="tab") {select(tabs.at(target.index));return;}
    if (action=="closeTab") {close(tabs.at(target.index));return;}
    if (!active) return;
    if (action=="mode") {invoke({"mode",modes.at(target.index).first});return;}
    if (action=="menu" || action=="exportMenu" || action=="tabs") {
        POINT pt{target.bounds.left,target.bounds.bottom+units(2)};ClientToScreen(hwnd,&pt);
        popup(action=="menu"?menuNames.at(target.index).first:action,pt);return;
    }
    invoke({action});
}
} // namespace studio
