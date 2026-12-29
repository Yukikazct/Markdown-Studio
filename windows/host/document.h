#pragma once
#include "common.h"

namespace studio {
enum class Eol : uint8_t { CRLF, LF, CR };
// Only this boundary deals with disk encodings. The editor always sees UTF-8 with LF.
struct Text {
    std::string body, encoding = "utf8", bom;
    Eol ending = Eol::CRLF;
    std::vector<Eol> mixed;
    std::string label() const;
    std::string lineLabel() const;
    Bytes encode(std::string_view value, bool asUtf8 = false) const;
};
Text decode(std::string_view bytes, std::string encoding = {});

struct Document {
    std::string key = id(), label;
    Path file;
    Text base;
    Bytes bytes;
    bool recovery = false, dirty = false;
    // A recovery tab is an independent copy. Its source remains available
    // until the user has successfully written the recovered text to a file.
    std::string recoveredFrom;
    int64_t recoveredAt=0;
    static Document open(const Path& file, const std::string& encoding = {});
    static Document untitled(std::string text = {}, std::string label = {}, bool recovered = false);
    bool changedOnDisk() const;
    std::string name() const;
    Json info() const;
    void save(const std::string& expected, std::string_view text, const Path& dest, bool force = false,
              bool asUtf8 = false, const Destination* chosen = nullptr);
};
} // namespace studio
