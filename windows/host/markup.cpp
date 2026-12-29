#include "studio.h"
#include <richedit.h>

namespace studio {
namespace {
using Pair=std::pair<std::wstring,std::wstring>;
const std::map<std::string,Pair> markers{
    {"bold",{L"**",L"**"}},{"italic",{L"*",L"*"}},{"strike",{L"~~",L"~~"}},{"mark",{L"==",L"=="}},
    {"inlineCode",{L"\x60",L"\x60"}},{"inlineMath",{L"$",L"$"}},{"underline",{L"<u>",L"</u>"}},
    {"sub",{L"<sub>",L"</sub>"}},{"sup",{L"<sup>",L"</sup>"}},
    {"codeBlock",{L"\x60\x60\x60\n",L"\n\x60\x60\x60"}},{"mathBlock",{L"$$\n",L"\n$$"}}
};
const std::set<std::string> lines{
    "heading","headingUp","headingDown","quote","ordered","bullet","task","toggleTask","indent","outdent"
};
int heading(std::wstring_view line) {
    auto n=line.find_first_not_of('#');
    return n>=1 && n<=6 && n<line.size() && (line[n]==' ' || line[n]=='\t')?(int)n:0;
}
std::wstring transform(std::wstring_view row,const Command& cmd,int ordinal) {
    auto& key=cmd.name;
    auto i=std::min(row.size(),row.find_first_not_of(L" \t"));
    std::wstring indent(row.substr(0,i));
    row.remove_prefix(i);
    if (key=="indent") return L"    "+indent+std::wstring(row);
    if (key=="outdent") return indent.substr(std::min<size_t>(indent.starts_with(L'\t')?1:4,i))+std::wstring(row);
    if (key.starts_with("heading")) {
        int old=heading(row);
        int level=key=="heading"?cmd.value.get<int>():key=="headingUp"?std::max(1,old-1):std::min(6,old+1);
        level=std::clamp(level,0,6);
        if (old) row.remove_prefix(old+1);
        return indent+(level?std::wstring(level,'#')+L" ":L"")+std::wstring(row);
    }
    if (key=="quote") return indent+(row.starts_with(L"> ")?std::wstring(row.substr(2)):L"> "+std::wstring(row));
    bool bullet=row.size()>1 && (row.front()=='*' || row.front()=='-' || row.front()=='+') && row[1]==' ';
    auto number=row.find_first_not_of(L"0123456789");
    bool ordered=number && number<=9 && number+2<=row.size() && (row[number]=='.'||row[number]==')') && row[number+1]==' ';
    bool task=bullet && row.size()>=5 && row[2]=='[' && row[4]==']' && (row[3]==' ' || row[3]=='x' || row[3]=='X');
    if (key=="toggleTask" && task) {
        auto value=std::wstring(row);
        value[3]=value[3]==' '?'x':' ';
        return indent+value;
    }
    if (task) row.remove_prefix(row.size()>=6 && row[5]==' '?6:5);
    else if (bullet) row.remove_prefix(2);
    else if (ordered) row.remove_prefix(number+2);
    if (key=="ordered") indent+=std::to_wstring(ordinal)+L". ";
    else if (key=="bullet" && (!bullet || task)) indent+=L"- ";
    else if (key=="toggleTask" || (key=="task" && !task)) indent+=L"- [ ] ";
    return indent+std::wstring(row);
}
} // namespace

bool PlainEditor::supports(std::string_view action) {
    const std::string key(action);
    return markers.contains(key) || lines.contains(key) || key=="link" || key=="rule" || key=="image";
}
void PlainEditor::formatSelection(const Command& cmd) {
    auto t=tab.lock();
    if (!t || t->mode=="preview") return;
    auto& key=cmd.name;
    if (!supports(key)) return;
    if (key=="image") {
        auto files=pickFiles(t->owner(),false,true);
        if (!files.empty()) {
            auto path=insertImage(t->doc.file,files.front());
            replace(L"!["+files.front().stem().wstring()+L"]("+wide(path)+L")");
        }
        return;
    }
    CHARRANGE selection{};
    SendMessageW(editor,EM_EXGETSEL,0,(LPARAM)&selection);
    std::wstring content=wide(text());
    size_t a=std::min<size_t>(selection.cpMin,content.size()),b=std::min<size_t>(selection.cpMax,content.size());
    auto apply=[&](std::wstring value,size_t start,size_t end) {
        SendMessageW(editor,EM_SETSEL,a,b);
        replace(value);
        SendMessageW(editor,EM_SETSEL,a+start,a+end);
        SendMessageW(editor,EM_SCROLLCARET,0,0);
        focus();
        status();
    };
    auto selected=content.substr(a,b-a);
    if (key=="rule") {apply(L"\n\n---\n\n",7,7);return;}
    if (key=="link") {
        if (selected.empty()) selected=L"链接文字";
        auto value=L"["+selected+L"](https://)";
        apply(value,value.size()-9,value.size()-1);
        return;
    }
    if (markers.contains(key)) {
        auto& [prefix,suffix]=markers.at(key);
        if (a>=prefix.size() && content.compare(a-prefix.size(),prefix.size(),prefix)==0 &&
            content.compare(b,suffix.size(),suffix)==0) {
            a-=prefix.size();b+=suffix.size();
            apply(selected,0,selected.size());
        } else apply(prefix+selected+suffix,prefix.size(),prefix.size()+selected.size());
        return;
    }
    // Find logical paragraphs, independent of RichEdit's visual word wrapping.
    auto caret=b-a;
    auto oldEnd=b;
    a=a?content.rfind(L'\n',a-1)+1:0;
    if (caret && b && content[b-1]=='\n') --b;
    b=std::min(content.find(L'\n',b),content.size());
    std::wstring output;
    int ordinal=0;
    for (size_t pos=a;pos<=b;) {
        auto at=std::min(content.find(L'\n',pos),b);
        if (pos!=a) output+='\n';
        output+=transform(std::wstring_view(content).substr(pos,at-pos),cmd,++ordinal);
        if (at==b) break;
        pos=at+1;
    }
    if (!caret) {
        auto next=output.size()-std::min(output.size(),b-oldEnd);
        apply(output,next,next);
    } else apply(output,0,output.size());
}
} // namespace studio
