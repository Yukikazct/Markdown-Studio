#pragma once
#include "common.h"

namespace studio {
// Only generated formatting commands enter the RTF stream. All user strings
// (including raw HTML, backslashes and braces) are written as literal text.
struct Chapter {
    unsigned level;
    long source;
    std::wstring title;
};
struct Reading {
    std::string rtf;
    std::vector<Chapter> chapters;
};
Reading renderNative(std::wstring_view input, int fontPixels, COLORREF ink, COLORREF accent,
                     COLORREF muted, COLORREF highlight, int widthDip);
} // namespace studio
