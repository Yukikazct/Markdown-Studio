#include "preview.h"
#include <md4c.h>
#include <charconv>

namespace studio {
namespace {
std::string color(COLORREF c) {
    return "\\red"+std::to_string(GetRValue(c))+"\\green"+std::to_string(GetGValue(c))+
        "\\blue"+std::to_string(GetBValue(c))+";";
}

struct Builder {
    Reading result;
    std::string& rtf=result.rtf;
    std::wstring_view input;
    int size, width;
    struct List {bool ordered;unsigned next;};
    std::vector<List> lists;
    int quote=0,columns=0,cell=0;
    bool paragraph=false,heading=false,marker=false;
    std::exception_ptr failure;

    Builder(std::wstring_view text,int px,COLORREF ink,COLORREF accent,COLORREF muted,COLORREF background,int widthDip)
        :input(text),size(std::clamp(px,10,48)*3/2),width(std::max(180,widthDip)*15) {
        rtf.reserve(std::min<size_t>(text.size()*3+512,8*MiB));
        rtf="{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1"
            "{\\fonttbl{\\f0\\fnil\\fcharset134 Microsoft YaHei UI;}{\\f1\\fmodern Consolas;}"
            "{\\f2\\fnil Segoe UI Symbol;}}{\\colortbl ;"+color(ink)+color(accent)+color(muted)+color(background)+"}";
    }
    void literal(std::wstring_view s) {
        for (wchar_t c:s) {
            if (c==L'\n' || c==L'\r') rtf+="\\line ";
            else if (c==L'\t') rtf+="\\tab ";
            else if (c>=32 && c<127) {
                if (c==L'\\' || c==L'{' || c==L'}') rtf+='\\';
                rtf+=(char)c;
            } else {
                rtf+="\\u";
                char digits[12];
                auto end=std::to_chars(digits,digits+sizeof(digits),(int)(int16_t)c).ptr;
                rtf.append(digits,end);
                rtf+='?';
            }
        }
    }
    void finish() {
        if (paragraph) rtf+="\\par}";
        marker=paragraph=false;
    }
    void begin(int height=0,int before=0,int after=130) {
        finish();
        int left=std::min(10,quote+(int)lists.size())*340;
        rtf+="{\\pard\\plain\\f0\\cf1\\fs"+std::to_string(height?height:size)+
            "\\sb"+std::to_string(before)+"\\sa"+std::to_string(after)+"\\sl252\\slmult1\\li"+std::to_string(left);
        if (quote) rtf+="\\cf3";
        rtf+=' ';
        paragraph=true;
    }
    void enter(MD_BLOCKTYPE type,void* detail) {
        switch (type) {
        case MD_BLOCK_H: {
            auto level=std::clamp(((MD_BLOCK_H_DETAIL*)detail)->level,1u,6u);
            constexpr int scale[]{0,180,152,130,115,105,100};
            begin(size*scale[level]/100,result.chapters.empty()?0:170,90);
            rtf+="\\b ";
            result.chapters.push_back({level,-1,{}});
            heading=true;
            break;
        }
        case MD_BLOCK_QUOTE: finish(); ++quote;break;
        case MD_BLOCK_UL: finish();lists.push_back({false,0});break;
        case MD_BLOCK_OL: finish();lists.push_back({true,((MD_BLOCK_OL_DETAIL*)detail)->start});break;
        case MD_BLOCK_LI: {
            begin(size,0,62);
            auto item=(MD_BLOCK_LI_DETAIL*)detail;
            rtf+="\\fi-300 {\\cf2 ";
            if (item->is_task) {
                rtf+="\\f2 ";
                literal(item->task_mark==' '?L"☐":L"☑");
            } else if (!lists.empty() && lists.back().ordered) rtf+=std::to_string(lists.back().next++)+".";
            else literal(L"•");
            rtf+="}  ";
            marker=true;
            break;
        }
        case MD_BLOCK_P:
            if (!marker) begin();
            if (quote) {rtf+="{\\cf2 ";literal(L"▎");rtf+="} ";}
            marker=false;
            break;
        case MD_BLOCK_CODE: begin(size-2,50,150);rtf+="\\f1\\cf2\\highlight4 ";break;
        case MD_BLOCK_HR: begin(size,40,105);rtf+="\\cf3 ";literal(L"──────────────────");break;
        case MD_BLOCK_TABLE: columns=std::clamp((int)((MD_BLOCK_TABLE_DETAIL*)detail)->col_count,1,50);break;
        case MD_BLOCK_TR: {
            begin(size-1,0,60);
            cell=0;
            int step=std::max(600,(width-100)/std::max(1,columns));
            for (int i=1;i<columns;++i) rtf+="\\tx"+std::to_string(step*i);
            rtf+=' ';
            break;
        }
        case MD_BLOCK_TH:case MD_BLOCK_TD:
            if (cell++) rtf+="\\tab ";
            if (type==MD_BLOCK_TH) rtf+="\\b\\cf2 ";
            break;
        default:break;
        }
    }
    void leave(MD_BLOCKTYPE type) {
        switch (type) {
        case MD_BLOCK_UL:case MD_BLOCK_OL: finish();if (!lists.empty()) lists.pop_back();break;
        case MD_BLOCK_QUOTE: finish();--quote;break;
        case MD_BLOCK_H: {
            auto& h=result.chapters.back();
            if (h.source<0) h.source=0;
            if (h.title.empty()) h.title=L"无标题";
            heading=false;
            finish();
            break;
        }
        case MD_BLOCK_LI:case MD_BLOCK_P:case MD_BLOCK_HR:case MD_BLOCK_TR:case MD_BLOCK_CODE:case MD_BLOCK_DOC:
            finish();break;
        default:break;
        }
    }
    void span(MD_SPANTYPE type) {
        rtf+='{';
        switch (type) {
        case MD_SPAN_EM:rtf+="\\i ";break;
        case MD_SPAN_STRONG:rtf+="\\b ";break;
        case MD_SPAN_DEL:rtf+="\\strike ";break;
        case MD_SPAN_IMG:rtf+="\\cf3 ";literal(L"〔图像 · ");break;
        case MD_SPAN_A:rtf+="\\ul\\cf2 ";break;
        case MD_SPAN_CODE:rtf+="\\f1\\cf2\\highlight4 ";break;
        case MD_SPAN_LATEXMATH:case MD_SPAN_LATEXMATH_DISPLAY:rtf+="\\f1\\cf2 ";break;
        default:break;
        }
    }
    void text(MD_TEXTTYPE type,std::wstring_view value) {
        if (heading) {
            auto& h=result.chapters.back();
            auto at=(uintptr_t)value.data(), first=(uintptr_t)input.data();
            if (h.source<0 && at>=first && at-first<input.size()*sizeof(wchar_t))
                h.source=(long)((at-first)/sizeof(wchar_t));
            if (h.title.size()<160) h.title+=value.substr(0,160-h.title.size());
            if (!h.title.empty() && IS_HIGH_SURROGATE(h.title.back())) h.title.pop_back();
        }
        if (type==MD_TEXT_BR || type==MD_TEXT_SOFTBR) {rtf+="\\line ";return;}
        if (type==MD_TEXT_NULLCHAR) {literal(L"�");return;}
        if (type==MD_TEXT_ENTITY) {
            if (value==L"&amp;") value=L"&";
            else if (value==L"&lt;") value=L"<";
            else if (value==L"&gt;") value=L">";
            else if (value==L"&quot;") value=L"\"";
            else if (value==L"&nbsp;") value=L"\u00a0";
            else if (value==L"&apos;") value=L"'";
        }
        literal(value);
    }
    template<class F> static int doCall(void* ctx,F f) noexcept {
        auto& self=*static_cast<Builder*>(ctx);
        try {
            if (self.rtf.size()>96*MiB) throw Error("原生预览过大，请使用源码模式。");
            f(self);return 0;
        } catch (...) {self.failure=std::current_exception();return 1;}
    }
};
} // namespace

Reading renderNative(std::wstring_view input,int fontPixels,COLORREF ink,COLORREF accent,COLORREF muted,
                     COLORREF highlight,int widthDip) {
    if (input.size()>8*MiB) throw Error("文稿过长，已保留源码视图。");
    Builder b(input,fontPixels,ink,accent,muted,highlight,widthDip);
    MD_PARSER parser{};
    parser.flags=MD_DIALECT_GITHUB|MD_FLAG_NOHTML|MD_FLAG_LATEXMATHSPANS;
    parser.enter_block=[](MD_BLOCKTYPE kind,void* info,void* ctx){
        return Builder::doCall(ctx,[&](Builder& s){s.enter(kind,info);});
    };
    parser.leave_block=[](MD_BLOCKTYPE kind,void*,void* ctx){
        return Builder::doCall(ctx,[&](Builder& s){s.leave(kind);});
    };
    parser.enter_span=[](MD_SPANTYPE kind,void*,void* ctx){
        return Builder::doCall(ctx,[&](Builder& s){s.span(kind);});
    };
    parser.leave_span=[](MD_SPANTYPE kind,void*,void* ctx){
        return Builder::doCall(ctx,[&](Builder& s){
            if (kind==MD_SPAN_IMG) s.literal(L"〕");
            s.rtf+='}';
        });
    };
    parser.text=[](MD_TEXTTYPE kind,const MD_CHAR* str,MD_SIZE len,void* ctx){
        return Builder::doCall(ctx,[&](Builder& s){s.text(kind,{str,len});});
    };
    int code=md_parse(input.data(),(MD_SIZE)input.size(),&parser,&b);
    if (b.failure) std::rethrow_exception(b.failure);
    if (code) throw Error("无法生成原生 Markdown 预览。");
    b.rtf+='}';
    return std::move(b.result);
}
} // namespace studio
