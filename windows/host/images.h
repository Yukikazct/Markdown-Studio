#pragma once
#include "library.h"

namespace studio {
struct ImageProblem : Error { using Error::Error; };
struct ImageSource { Bytes data; std::string type; };
ImageSource localImage(const Path& root, const Path& doc, std::string_view url);
std::string insertImage(const Path& doc, const Path& file, const Json& clipboard = nullptr);

// Keep an exclusive write handle for every newly created asset until the document
// has been committed. Rollback deletes those exact file objects, never namesakes.
class ImageCopy {
    std::vector<std::unique_ptr<Handle>> created;
    Path folder;
    bool madeFolder = false;
public:
    Json changes = Json::array();
    ~ImageCopy();
    void commit();
    std::string prepare(const Path& root, const Path& doc, const Path& dest, const std::string& text, const Json& refs);
};
} // namespace studio
