#pragma once
#include "document.h"

namespace studio {
bool markdown(const Path& file);
bool isImage(const Path& file);
std::string mime(const Path& file);
std::string unescapeUrl(std::string_view value);
Path resolveLink(const Path& base, std::string_view link);
bool allowed(const Path& root, const Path& current, const Path& file);
Json listFiles(const Path& root, const Path& dir);
Json search(const Path& root, const std::string& query, bool full, const std::function<bool()>& canceled);
struct Entry {
    Path file;
    bool folder;
    bool root;
};
Entry inspect(const Path& root, const Path& file);
Path organize(const Entry& entry, std::string_view op, const std::string& name);
} // namespace studio
