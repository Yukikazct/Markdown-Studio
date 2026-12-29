#include "studio.h"

namespace studio {
Json Tab::request(const std::string& name, const Json& value) {
    auto frame=parent.lock();
    if (!frame || dead) return nullptr;
    if (name=="save") return save(value);
    if (name=="revealExport") {
        if (lastExport.empty() || !fs::is_regular_file(lastExport)) throw Error("找不到上次导出的文件。");
        showInFolder(lastExport);
        return nullptr;
    }
    if (name=="opened") return doc.changedOnDisk();
    if (name=="list") return listFiles(root,value.is_string()?pathOf(value):root);
    if (name=="drafts") return app->store.drafts(app->active());
    if (name=="versions") return app->store.versions(doc.file);
    if (name=="versionText") return app->store.version(doc.file,value.get<std::string>());
    if (name=="draftText") {
        auto key=value.get<std::string>();
        if (app->active().contains(key)) throw Error("这份文稿已打开。");
        return app->store.draft(key).at("text");
    }
    if (name=="diskText") {
        if (doc.file.empty() || value!=doc.key) throw Error("当前文稿已切换或尚未保存。");
        if (!fs::exists(doc.file)) return nullptr;
        return Document::open(doc.file,doc.base.encoding).base.body;
    }
    if (name=="clearRecent") {
        app->store.clearRecent();
        app->closed.clear();
        app->refresh();
        return true;
    }
    if (name=="recent") {
        Json result=Json::array();
        if (app->store.prefs.value("rememberRecent",true))
            for (const auto& file:app->store.recent) result.push_back(pathString(file));
        return result;
    }
    if (name=="beginFolder" && welcome && !root.empty() && !doc.dirty) {
        setDocument(Document::untitled(),root);
        send("folderChanged",pathString(root));
    } else if (name=="home") {
        for (auto& tab:frame->tabs)
            if (tab->welcome && !tab->plain) {frame->select(tab);return nullptr;}
        frame->add(Document::untitled({},"开始"),{},true);
    } else if (name=="create" || name=="nativeTemplate") {
        Json item=value;
        if (name=="nativeTemplate") {
            auto templates=Json::parse(resource(ResourceTemplates));
            item=templates.at(value.get<size_t>());
        } else if (value.at("id")!=doc.key) throw Error("当前文稿已切换，请再次选择模板。");
        const auto& text=item.at("text").get_ref<const std::string&>();
        if (text.size()>2*MiB) throw Error("内容过长，请保存为文件后打开。");
        auto next=Document::untitled(text,safeFilename(item.value("name","未命名")),!text.empty());
        auto target=shared_from_this();
        if (welcome && !doc.dirty && !busy && !exporting) setDocument(std::move(next));
        else target=frame->add(std::move(next),root);
        if (!target->plain && item.value("review",false)) target->send("submitWork");
    } else if (name=="new" || name=="newTab") {
        if (welcome && !plain && !doc.dirty && !busy && !exporting) setDocument(Document::untitled());
        else frame->add(Document::untitled(),root);
    }
    else if (name=="newWindow" || name=="nativeWindow") {
        auto other=app->newWindow(name=="nativeWindow" || frame->plain);
        other->add(Document::untitled(),root);
        other->show();
    } else if (name=="close") frame->close(shared_from_this());
    else if (name=="open" || name=="openEncoded") {
        for (auto& file:pickFiles(owner())) app->open(frame,file,value.is_string()?value.get<std::string>():"",root);
    } else if (name=="reopen") {
        while (!app->closed.empty()) {
            auto path=app->closed.front(); app->closed.pop_front();
            if (!fs::is_regular_file(path)) continue;
            app->open(frame,path);
            return nullptr;
        }
        notice("没有可重新打开的文件。");
    } else if (name=="folder") {
        auto chosen=pickFiles(owner(),true);
        if (!chosen.empty()) folder(chosen.front());
    } else if (name=="reload") {
        if (doc.file.empty()) throw Error("当前文稿还未保存。");
        reopen(doc.base.encoding,true);
    } else if (name=="reopenEncoding") {
        if (value.at("id")==doc.key) reopen(value.at("encoding").get<std::string>());
    } else if (name=="organize") organizeEntry(value);
    else if (name=="openEntry") {
        auto file=pathOf(value.at("file"));
        if (!markdown(file) || (!allowed(root,doc.file,file) &&
            std::find(app->store.recent.begin(),app->store.recent.end(),file)==app->store.recent.end()))
            throw Error("请从文件菜单打开此文稿。");
        if (value.value("newWindow",false) && !app->find(file)) {
            auto next=Document::open(file);
            auto window=app->newWindow(frame->plain);
            window->add(std::move(next),root,false,value.value("line",0));
            app->remember(file);
            window->show();
        } else app->open(frame,file,{},root,value.value("line",0));
    } else if (name=="reveal") {
        auto path=value.is_string()?pathOf(value):doc.file;
        if (samePath(path,doc.file) || allowed(root,doc.file,path)) showInFolder(path);
        else if (path.empty()) throw Error("当前文稿还未保存。");
    } else if (name=="image") {
        if (value.is_object() && value.contains("base64")) return insertImage(doc.file,{},value);
        auto files=pickFiles(owner(),false,true);
        if (!files.empty()) return insertImage(doc.file,files.front());
    } else if (name=="link") link(value.get<std::string>());
    else if (name=="prefs") {
        app->preferences(*this,value);
        if (value.contains("rememberRecent") && !value.value("rememberRecent",true)) {
            app->closed.clear();
            app->refresh();
        }
    }
    else if (name=="readVersion") {
        auto text=app->store.version(doc.file,value.get<std::string>());
        frame->add(Document::untitled(text,doc.name()+" · 历史副本",true),root);
    } else if (name=="clearVersions") {
        if (ask(owner(),"清除这篇文稿的历史版本？","当前文稿和原文件不会改变。旧版本清除后无法找回。",{L"取消",L"清除历史版本"})==1)
            app->store.clearHistory(doc.file);
    } else if (name=="restore") {
        auto key=value.get<std::string>();
        if (app->active().contains(key)) throw Error("这份文稿已打开。");
        auto draft=app->store.draft(key);
        auto path=pathOf(draft["path"]);
        auto copy=Document::untitled(draft.at("text").get<std::string>(),draft.value("name","未命名")+" · 恢复副本",true);
        copy.recoveredFrom=key;
        copy.recoveredAt=draft.at("date").get<int64_t>();
        frame->add(std::move(copy),path.parent_path());
    } else if (name=="restoreLegacy") frame->add(Document::untitled(value.get<std::string>(),"草稿副本",true));
    else if (name=="manual") frame->add(app->manual(!!plain));
    else if (name=="example") app->example(frame);
    else if (name=="courseExample") {
        auto sample=Document::untitled(std::string(resource(ResourceCourseExample)),"统计练习与排版演示");
        auto target=frame->add(std::move(sample));
        if (!target->plain) target->send("submitWork");
    }
    else if (name=="copy") setClipboard(owner(),value.at("text").get_ref<const std::string&>());
    else if (name=="about") showAbout(owner());
    else throw Error("未知操作。");
    return nullptr;
}
void Tab::folder(const Path& path) {
    if (!fs::is_directory(path)) throw Error("找不到该文件夹。");
    if (searchStop) *searchStop=true;
    root=actual(path);
    send("folderChanged",pathString(root));
}
Json Tab::drop(const std::vector<Path>& files) {
    Json result=Json::array();
    auto frame=parent.lock();
    for (auto& file:files) {
        if (!file.is_absolute()) continue;
        if (fs::is_directory(file)) folder(file);
        else if (markdown(file)) app->open(frame,file,{},root);
        else if (isImage(file)) result.push_back(Json{{"name",utf8(file.stem().wstring())},{"link",insertImage(doc.file,file)}});
    }
    return result;
}
void Tab::link(const std::string& href) {
    auto prefix=lower(wide(href).substr(0,8));
    if (prefix.starts_with(L"https://") || prefix.starts_with(L"http://") || prefix.starts_with(L"mailto:")) {
        openUrl(owner(),href);
        return;
    }
    auto index=href.find('#');
    auto rel=href.substr(0,index);
    auto hash=index==href.npos?"":href.substr(index+1);
    auto file=resolveLink(doc.file.empty()?root:doc.file.parent_path(),rel);
    if (!markdown(file) && !isImage(file) && lower(file.extension().wstring())!=L".pdf")
        throw Error("不支持直接打开此类型的链接。");
    if (!allowed(root,doc.file,file) && !ask(owner(),"打开文件夹外部的文件？",pathString(file),{L"取消",L"打开"})) return;
    if (markdown(file)) app->open(parent.lock(),file,{},root,0,hash);
    else showInFolder(file);
}
void Tab::organizeEntry(const Json& value) {
    auto op=value.at("op").get<std::string>();
    auto selected=inspect(root,pathOf(value.at("file")));
    auto& file=selected.file;
    if (op=="copyPath") {setClipboard(owner(),utf8(file.native()));return;}
    if (op=="open") {app->open(parent.lock(),file,{},root);return;}
    auto& recent=app->store.recent;
    if (op=="trash") {
        if (selected.folder || selected.root) throw Error("这里只能移除 Markdown 文稿。");
        if (app->find(file)) throw Error("请先关闭这份文稿，再将它移到回收站。");
        if (!ask(owner(),"将“"+utf8(file.filename().wstring())+"”移到回收站？","",{L"取消",L"移到回收站"})) return;
        if (app->find(file)) throw Error("文件正在使用。");
        inspect(root,file);
        recycle(owner(),file);
        std::erase(recent,file);
    } else {
        if (op=="rename") for (auto& other:app->tabs()) {
            if (inside(file,other->doc.file) && (other->busy || other->exporting))
                throw Error("请等待保存操作完成。");
        }
        auto dest=organize(selected,op,value.value("name",""));
        if (op=="rename") {
            auto adjust=[&](Path& p) {
                if (p.empty()) return;
                auto rel=p.lexically_relative(file);
                if (rel==L".") p=dest;
                else if (selected.folder && !rel.empty() && *rel.begin()!=L"..") p=dest/rel;
            };
            for (auto& t:app->tabs()) {adjust(t->root);adjust(t->doc.file);}
            for (auto& p:recent) adjust(p);
            for (auto& p:app->closed) adjust(p);
        }
        if (op=="duplicate" || op=="newFile") app->open(parent.lock(),dest,{},root);
    }
    app->refresh();
    app->store.write();
}
} // namespace studio
