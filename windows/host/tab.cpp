#include "studio.h"

namespace studio {
HWND Tab::owner() const {
    auto frame=parent.lock();
    return frame?frame->hwnd:nullptr;
}
bool Tab::active() const {
    auto frame=parent.lock();
    return frame && frame->active.get()==this;
}
void Tab::initialize() {
    auto frame=parent.lock();
    if (!frame) return;
    app->store.hold(draftLease,doc.key);
    app->store.hold(recoveryLease,doc.recoveredFrom);
    if (frame->plain) {
        plain=std::make_shared<PlainEditor>(shared_from_this());
        plain->create();
        ready=true;
    } else startBrowser();
}
void Tab::dispose() {
    dead=true;
    draftLease.reset();
    recoveryLease.reset();
    if (searchStop) *searchStop=true;
    exporting.reset();
    plain.reset();
    if (controller) controller->Close();
    view.Reset(); controller.Reset();
    parent.reset();
}
void Tab::fallback(std::string message) {
    if (plain || dead) return;
    if (controller) controller->Close();
    view.Reset();controller.Reset();
    if (doc.dirty) {
        try {
            auto saved=app->store.draft(doc.key);
            auto copy=Document::untitled(saved.at("text").get<std::string>(),doc.name()+" · 已恢复",true);
            copy.recoveredFrom=doc.key;
            copy.recoveredAt=saved.at("date").get<int64_t>();
            doc=std::move(copy);
            recoveryLease.reset(std::exchange(draftLease.value,INVALID_HANDLE_VALUE));
            app->store.hold(draftLease,doc.key);
            message+=" 已载入最近的恢复草稿。";
        } catch (...) { message+=" 没有可用的恢复草稿，已载入最后一次保存的内容。"; }
    }
    plain=std::make_shared<PlainEditor>(shared_from_this());
    plain->create();
    ready=true; modal=false;
    if (auto frame=parent.lock()) frame->refresh();
    alert(owner(),message);
}
void Tab::position() {
    auto frame=parent.lock();
    if (!frame) return;
    if (controller) {
        controller->put_Bounds(frame->area());
        controller->put_IsVisible(active() && !IsIconic(frame->hwnd));
    }
    if (plain) plain->position();
}
void Tab::focus() {
    if (!active()) return;
    if (plain) plain->focus();
    else if (controller && ready) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}
void Tab::setDocument(Document next, Path newRoot, int line, std::string jump) {
    if (searchStop) *searchStop=true;
    app->store.hold(draftLease,next.key);
    app->store.hold(recoveryLease,next.recoveredFrom);
    doc=std::move(next);
    if (!newRoot.empty()) root=std::move(newRoot);
    startLine=line; anchor=std::move(jump);
    welcome=false;
    lastVersion=0;
    if (plain) plain->load();
    else if (ready) send("load",payload());
    if (auto frame=parent.lock()) frame->refresh();
    focus();
}
Json Tab::payload() const {
    auto data=doc.info();
    data.update(Json{{"text",doc.base.body},{"root",root.empty()?Json(nullptr):Json(pathString(root))},
                     {"prefs",app->store.prefs},{"dark",app->systemDark},{"version",STUDIO_VERSION},
                     {"welcome",welcome},{"line",startLine},{"anchor",anchor},{"recent",Json::array()}});
    if (!data["prefs"].contains("theme")) data["prefs"]["theme"]="auto";
    for (auto& path:app->store.recent) {
        if (data["recent"].size()>=10) break;
        data["recent"].push_back(pathString(path));
    }
    return data;
}
void Tab::send(std::string action, Json value) {
    if (dead) return;
    if (plain) {plain->command(Command{action,std::move(value)});return;}
    if (!ready || !view) { queued.push_back({std::move(action),std::move(value)}); return; }
    Json packet={{"action",action},{"value",std::move(value)}};
    view->PostWebMessageAsJson(wide(packet.dump()).c_str());
}
void Tab::notice(std::string message) {
    if (dead) return;
    if (plain || !ready) alert(owner(),message);
    else send("notice",std::move(message));
}
void Tab::reply(int seq, Json value, const std::string& error) {
    if (dead) return;
    if (!seq) { if (!error.empty()) notice(error); return; }
    if (!view) return;
    Json packet={{"seq",seq}};
    if (error.empty()) packet["value"]=std::move(value); else packet["error"]=error;
    view->PostWebMessageAsJson(wide(packet.dump()).c_str());
}
void Tab::receive(Json msg, std::vector<Path> drops) {
    auto frame=parent.lock();
    if (!frame || dead) return;
    int seq=msg.value("seq",0);
    try {
        auto key=msg.at("key").get<std::string>();
        auto& value=msg["value"];
        if (key=="ui") {
            mode=value.value("mode","writing"); side=value.value("side",true); modal=value.value("modal",false);
            field=value.value("field",false);
            if (active()) frame->refresh();
            return;
        }
        if (key=="context") {
            if (!active()) return;
            POINT pt{};
            GetCursorPos(&pt);
            frame->popup("context",pt,-1,value);
            return;
        }
        if (key=="dirty" || key=="draft") {
            if (value.at("id")!=doc.key) {reply(seq,false);return;}
            if (key=="dirty") dirty(value.value("status",true));
            else if (doc.dirty) saveDraft(value.at("text").get_ref<const std::string&>());
            if (seq) reply(seq,doc.dirty);
            return;
        }
        if (key=="initial") {
            loadedKey=doc.key;
            auto data=payload();
            if (app->tabs().size()==1) data["drafts"]=app->store.drafts(app->active()).size();
            data["repairedPrefs"]=std::exchange(app->store.repaired,false);
            reply(seq,std::move(data));
            return;
        }
        if (key=="ready") {
            ready=true;
            if (doc.key!=loadedKey) send("load",payload());
            for (auto& cmd:queued) send(std::move(cmd.name),std::move(cmd.value));
            queued.clear();
            focus();
            frame->refresh();
            reply(seq);
            return;
        }
        if (key=="search") {
            if (searchStop) *searchStop=true;
            searchStop=std::make_shared<std::atomic_bool>(false);
            auto weak=weak_from_this();
            background([token=searchStop,base=root,term=value.value("query",""),full=value.value("fullText",false)] {
                return search(base,term,full,[&]{return token->load();});
            },[weak,seq](Json results, std::string error) {
                if (auto t=weak.lock()) t->reply(seq,std::move(results),error);
            });
            return;
        }
        if (key=="export") {exportFile(seq,std::move(value));return;}
        if (key=="drop") {reply(seq,drop(drops));return;}
        reply(seq,request(key,value));
    } catch (const std::exception& e) {reply(seq,nullptr,reason(e));}
}
void Tab::dirty(bool status) {
    doc.dirty=status;
    if (doc.dirty) welcome=false;
    else app->store.discard(doc);
    if (auto frame=parent.lock()) frame->refresh();
}
void Tab::saveDraft(const std::string& text) {
    app->store.storeDraft(doc,text);
}

Json Tab::save(const Json& data) {
    const auto canceled=Json{{"canceled",true}};
    if (busy) return canceled;
    if (!data.is_object() || data.at("id")!=doc.key || !data.at("text").is_string()) throw Error("文稿已切换，停止保存。");
    busy=true;
    Finally unlock{[&]{busy=false;}};
    auto& text=data.at("text").get_ref<const std::string&>();
    bool automatic=data.value("automatic",false),saveAs=data.value("saveAs",false),asUtf8=data.value("asUtf8",false);
    auto dest=doc.file;
    std::optional<Destination> target;
    bool force=false;
    if (automatic && (dest.empty() || doc.changedOnDisk())) return Json{{"canceled",true},{"conflict",!dest.empty()}};
    if (!dest.empty() && !saveAs && doc.changedOnDisk()) {
        target.emplace(dest);
        auto answer=ask(owner(),"“"+doc.name()+"”在磁盘上已更改或移走。","直接覆盖会丢失外部修改。另存可保留两份文稿。",
                        {L"另存为…",L"取消",L"仍然覆盖"},0,1);
        if (answer==1) return canceled;
        if (!answer) dest.clear(); else force=true;
    }
    if (saveAs || dest.empty()) {
        dest=chooseSave(owner(),suggestedName(doc,root,text,asUtf8));
        if (dest.empty()) return canceled;
        target.emplace(dest);
        if (asUtf8 && samePath(doc.file,dest)) throw Error("请为 UTF-8 副本选择其他文件名。");
    }
    if (dead || data.at("id")!=doc.key) return canceled;
    if (app->find(dest,this)) throw Error("该文件已在其他标签页中打开。");
    if (!target) target.emplace(dest);
    const auto old=doc.file;
    const bool same=samePath(old,dest);
    std::string output=text;
    ImageCopy copy;
    bool migrate=!plain && !same && data.contains("images");
    if (migrate) {
        try {output=copy.prepare(root,old,dest,text,data.at("images"));}
        catch (const ImageProblem& e) {
            if (ask(owner(),"无法一起保存文稿中的图片",reason(e)+"\n仅保存原文会保留原链接，跨目录后可能看不到图片。",
                    {L"取消",L"仅保存原文"})!=1) return canceled;
            migrate=false;
        }
    }
    bool historyWarning=false;
    if (same && app->store.prefs.value("versions",true) && (text!=doc.base.body || force)
        && (!automatic || now()-lastVersion>=60000)) {
        try {
            if (force && fs::exists(old)) app->store.remember(Document::open(old));
            else app->store.remember(doc);
            lastVersion=now();
        } catch (...) {historyWarning=true;}
    }
    doc.save(data.at("id").get_ref<const std::string&>(),output,dest,force,asUtf8,&*target);
    if (migrate) copy.commit();
    welcome=false;
    if (root.empty() || !inside(root,dest)) root=dest.parent_path();
    app->store.discard(doc);
    app->store.finishRecovery(doc);
    if (doc.recoveredFrom.empty()) recoveryLease.reset();
    if (!same) app->remember(dest);
    auto saved=doc.info();
    saved["root"]=pathString(root);
    auto update=saved;
    update["text"]=output;
    if (migrate && !copy.changes.empty()) {
        update["changes"]=std::move(copy.changes); update["previousText"]=text;
        saved["modifiedText"]=output;
    }
    send("saved",std::move(update));
    if (auto frame=parent.lock()) frame->refresh();
    if (!same) app->refresh();
    if (historyWarning) notice("保存成功，但未能记录这次本地历史。");
    return saved;
}
bool Tab::confirmSave(const Json& data) {
    if (!data.is_object() || data.at("id")!=doc.key) throw Error("无法确认当前文稿内容，已取消关闭。");
    if (!doc.recovery && data.at("text")==doc.base.body) return true;
    int answer=ask(owner(),"要保存对“"+doc.name()+"”所做的更改吗？","如果不保存，所做的修改将会丢失。",
                   {L"保存",L"不保存",L"取消"},0,2);
    if (answer==2) return false;
    if (answer==1) return true;
    return !save(data).value("canceled",false);
}
void Tab::reopen(const std::string& encoding, bool reload) {
    if (doc.file.empty() || busy) return;
    auto next=Document::open(doc.file,encoding);
    busy=true;
    send("encodingBusy",true);
    snapshot([self=shared_from_this(),next=std::move(next),reload](Json data) mutable {
        Finally unlock{[&]{self->busy=false;self->send("encodingBusy",false);}};
        try {
            auto& current=self->doc;
            if (data.is_null() || data.at("id")!=current.key) throw Error("文稿已切换，取消重读。");
            auto& text=data.at("text").get_ref<const std::string&>();
            if (current.dirty || current.base.body!=text) {
                auto choice=ask(self->owner(),reload?"从磁盘重新载入文稿？":"以 "+next.base.label()+" 重新打开文稿？",
                    "重新载入会替换未保存的修改。可以先把当前内容另存为独立的 UTF-8 副本。",
                    {L"取消",L"另存 UTF-8 副本…",L"放弃修改并重读"});
                if (choice==0) return;
                if (choice==1) {
                    auto dest=chooseSave(self->owner(),suggestedName(current,self->root,text,true));
                    if (dest.empty()) return;
                    if (app->find(dest)) throw Error("请选择其他文件名。");
                    const Destination chosen(dest);
                    auto detached=current;
                    ImageCopy copy;
                    auto output=copy.prepare(self->root,current.file,dest,text,data.at("images"));
                    detached.save(detached.key,output,dest,false,true,&chosen);
                    copy.commit();
                }
            }
            if (next.changedOnDisk()) throw Error("重读期间文件发生变化，已保留当前内容。");
            app->store.discard(current);
            self->setDocument(std::move(next));
            if (!self->plain) self->notice("已按 "+self->doc.base.label()+" 重新打开");
        } catch (const std::exception& e) {self->notice(reason(e));}
    });
}
} // namespace studio
