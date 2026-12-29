#include "common.h"

namespace studio {
namespace {
// PDF and DOCX streams are already compressed. A ZIP store entry avoids
// writing private intermediate files or adding another deflate dependency.
uint32_t crc32(std::string_view bytes) {
    static constexpr auto table=[] {
        std::array<uint32_t,256> t{};
        for (uint32_t i=0;i<256;++i) {
            uint32_t n=i;
            for (int bit=0;bit<8;++bit) n=(n>>1)^((n&1)?0xedb88320u:0);
            t[i]=n;
        }
        return t;
    }();
    uint32_t crc=0xffffffff;
    for (unsigned char ch:bytes) crc=table[(crc^ch)&255]^(crc>>8);
    return ~crc;
}
void word(Bytes& out,uint32_t v) {
    out.push_back((char)(v&255));out.push_back((char)((v>>8)&255));
}
void dword(Bytes& out,uint32_t v) {word(out,v);word(out,v>>16);}
}
Bytes submissionZip(std::string_view name, std::string_view docx, std::string_view pdf) {
    if (docx.size()>128*MiB || pdf.size()>512*MiB) throw Error("文稿过大，请分别导出。");
    const auto base=safeFilename(name);
    Bytes output,index;
    output.reserve(docx.size()+pdf.size()+1024);
    SYSTEMTIME t{};GetLocalTime(&t);
    auto add=[&](const std::string& entry,std::string_view data) {
        const auto offset=(uint32_t)output.size();
        Bytes record;
        word(record,20);word(record,0x0800);word(record,0);
        word(record,(t.wHour<<11)|(t.wMinute<<5)|(t.wSecond/2));
        word(record,((t.wYear-1980)<<9)|(t.wMonth<<5)|t.wDay);
        dword(record,crc32(data));
        dword(record,(uint32_t)data.size());dword(record,(uint32_t)data.size());
        word(record,(uint32_t)entry.size());word(record,0);
        dword(output,0x04034b50);output+=record;output+=entry;output+=data;
        dword(index,0x02014b50);word(index,20);index+=record;
        word(index,0);word(index,0);word(index,0);dword(index,0);
        dword(index,offset);index+=entry;
    };
    add(base+".docx",docx);add(base+".pdf",pdf);
    const auto offset=(uint32_t)output.size();
    output+=index;dword(output,0x06054b50);word(output,0);word(output,0);
    word(output,2);word(output,2);dword(output,(uint32_t)index.size());dword(output,offset);word(output,0);
    return output;
}
} // namespace studio
