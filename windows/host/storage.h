#pragma once
#include "document.h"

namespace studio {
class Storage {
    Path versionsFor(const Path& file) const;
    Path draftPath(const Document& doc) const;
    Json savedPrefs, savedPlacement;
    std::vector<Path> savedRecent;
    void load();
public:
    Path folder;
    Json prefs = Json::object();
    std::vector<Path> recent;
    Json placement;
    explicit Storage(Path root);
    bool repaired=false;
    void write(bool clear=false);
    void change(const Json& patch);
    void clearRecent();
    void addRecent(const Path& file);
    void storeDraft(const Document& doc, const std::string& text) const;
    void discard(const Document& doc) const;
    Json drafts(const std::set<std::string>& active) const;
    Json draft(std::string key) const;
    void hold(Handle& handle, const std::string& key) const;
    void finishRecovery(Document& doc) const;
    Json versions(const Path& file) const;
    void remember(const Document& doc) const;
    std::string version(const Path& file, const std::string& key) const;
    void clearHistory(const Path& file) const;
};
} // namespace studio
