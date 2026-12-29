'use strict';

const { app, BrowserWindow, dialog, ipcMain, protocol, shell, nativeTheme, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Document, atomicWrite, actualPath, markdownFile, imageFile, within } = require('./native/document');
const { buildMenu, contextMenu } = require('./native/menu');
const library = require('./native/library');
const {prepareAssets,ImageProblem}=require('./native/assets');
const { exportDocument } = require('./native/export');

// Keep the 1.x storage origin, including the last local draft. Test profiles always stay isolated.
if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  const dataPath=path.join(app.getPath('appData'),'markdown-studio');
  app.setPath('userData',dataPath);
  app.setPath('sessionData',dataPath);
}
app.setName('Markdown Studio');
protocol.registerSchemesAsPrivileged([{
  scheme:'studio-image',privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true}
}]);
const {Versions}=require('./native/versions');
const versions=new Versions(path.join(app.getPath('userData'),'Versions'));
const contexts = new Map();
const initialQueue = new Set();
const preferencesPath = path.join(app.getPath('userData'),'preferences.json');
const recoveryDir = path.join(app.getPath('userData'),'Recovery');
const entry = path.join(__dirname,'renderer','index.html');
let recent = [], prefs = {}, launching = true, committingQuit = false, decidingQuit = false;
let lastContext;
const closedFiles=[];

function getJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; }
}
function writePrefs() {
  try { atomicWrite(preferencesPath,JSON.stringify({recent,prefs}),0o600); } catch {}
}
function remember(file) {
  if (!file) return;
  recent = [file,...recent.filter(f=>f!==file)].slice(0,20);
  if (!app.commandLine.hasSwitch('user-data-dir')) app.addRecentDocument(file);
  writePrefs();
  configureMenu();
}
function configureMenu() {
  buildMenu((action,param)=>send(current() || create(),action,param),()=>create(),
    (file,encoding)=>guard(current(),()=>file ? openPath(file,{encoding}) : pickFile(current(),encoding)),
    recent,()=>{recent=[];app.clearRecentDocuments();writePrefs();configureMenu();});
}
function current() {
  const focused = BrowserWindow.getFocusedWindow();
  return (focused && contexts.get(focused.webContents.id)) ||
    (lastContext && alive(lastContext) ? lastContext : contexts.values().next().value);
}
function alive(c) {
  return !!c && !c.win.isDestroyed() && !c.win.webContents.isDestroyed();
}
function send(c, action, param) {
  if (!alive(c)) return;
  if (!c.ready) { c.queue.push([action,param]); return; }
  c.win.webContents.send('command',action,param);
}
function updateTitle(c) {
  if (!alive(c)) return;
  const title = c.doc.info().name;
  c.win.setTitle(title+' — Markdown Studio');
  c.win.setRepresentedFilename(c.doc.file || '');
  c.win.setDocumentEdited(c.doc.dirty);
}
function focus(c) {
  if (!alive(c)) return;
  if (c.win.isMinimized()) c.win.restore();
  c.win.show();
  c.win.focus();
}
async function guard(c, action) {
  try { return await action(); }
  catch (e) {
    const message = e.message || String(e);
    if (alive(c)) send(c,'notice',message);
    else if (app.isReady() && !committingQuit) dialog.showErrorBox('Markdown Studio',message);
    return null;
  }
}
function payload(c) {
  return {...c.doc.info(), text:c.doc.base.text, root:c.root, prefs, line:c.line, anchor:c.anchor, version:app.getVersion(),
    dark:nativeTheme.shouldUseDarkColors, welcome:c.welcome, recent:recent.slice(0,10)};
}
function docFor(file, encoding) {
  if (!fs.statSync(file).isFile()) throw Error('无法作为文稿打开此路径。');
  return new Document({file,encoding});
}
function draftPath(doc) { return path.join(recoveryDir,doc.id+'.json'); }
function saveDraft(c, text) {
  if (c.doc.base.text === text && !c.doc.recovery) { discardDraft(c.doc); return; }
  fs.mkdirSync(recoveryDir,{recursive:true,mode:0o700});
  atomicWrite(draftPath(c.doc), JSON.stringify({
    date:Date.now(), name:c.doc.info().name, path:c.doc.file, text
  }), 0o600);
}
function discardDraft(doc) {
  try { fs.unlinkSync(draftPath(doc)); } catch {}
}
function getDrafts() {
  if (!fs.existsSync(recoveryDir)) return [];
  const active = new Set([...contexts.values()].map(c=>c.doc.id));
  return fs.readdirSync(recoveryDir).filter(f=>f.endsWith('.json')&&!active.has(f.slice(0,-5)))
    .map(f=>{
      const data = getJson(path.join(recoveryDir,f));
      return data ? {id:f,name:data.name,date:data.date,path:data.path} : null;
    }).filter(Boolean).sort((a,b)=>b.date-a.date);
}

async function saveImages(c,dest,text,images) {
  try {return await prepareAssets(c,dest,text,images);}
  catch(error) {
    if (!(error instanceof ImageProblem)) throw error;
    const choice=await dialog.showMessageBox(c.win,{
      type:'warning',message:'无法一起保存文稿中的图片',
      detail:error.message+'\n仅保存原文会保留全部原始链接，副本中的相对路径图片可能无法显示。',
      buttons:['取消','仅保存原文'],defaultId:0,cancelId:0,noLink:true
    });
    return choice.response===1?{text,changes:[],rollback(){}}:null;
  }
}
async function writeCopy(c,doc,dest,request,force=false) {
  const {id,text,images,asUtf8}=request;
  const result=await saveImages(c,dest,text,images);
  if (!result) return null;
  try {
    if (result.changes.length && alive(c) && await c.win.webContents.executeJavaScript('window.studioSnapshot()')!==text)
      throw Error('复制图片期间出现新编辑，已保留当前内容。请重新保存。');
    if (!alive(c) || id!==c.doc.id || findOpen(dest,c))
      throw Error('文稿或保存位置已改变，请重新保存。');
    const info=doc.save({id:doc.id,text:result.text,dest,force,asUtf8});
    return {...result,info};
  } catch (error) {result.rollback();throw error;}
}
async function save(c, request) {
  const {id,text,saveAs,asUtf8,automatic} = request;
  const doc = c.doc;
  if (doc.id!==id || typeof text!=='string') throw Error('文稿已切换，已停止保存。');
  if (c.readingEncoding) return {canceled:true};
  if (c.saving) return c.saving;
  c.saving = (async()=>{
    let dest = doc.file;
    let force = false;
    if (automatic && (!dest || doc.changedOnDisk())) return {canceled:true,conflict:!!dest};
    if (dest && !saveAs && doc.changedOnDisk()) {
      const result = await dialog.showMessageBox(c.win,{
        type:'warning',message:'“'+doc.info().name+'”在磁盘上已更改或移走。',
        detail:'直接保存将覆盖外部修改。你可以另存当前内容以保留两份文稿。',
        buttons:['另存为…','取消','仍然覆盖'],defaultId:0,cancelId:1,noLink:true
      });
      if (result.response===1) return {canceled:true};
      if (result.response===0) dest=null;
      else force=true;
    }
    if (!dest || saveAs) {
      const suggested = (text.match(/^\s*#{1,6}\s+(.+?)\s*$/m)?.[1] || '未命名')
        .replace(/[/:*?"<>|\x00-\x1f]/g,'-').slice(0,80);
      const result = await dialog.showSaveDialog(c.win,{
        title:'保存 Markdown 文稿',defaultPath:doc.file && !asUtf8 ? doc.file :
          path.join(c.root || app.getPath('documents'),suggested+(asUtf8?'-UTF8':'')+'.md'),
        filters:[{name:'Markdown',extensions:['md','markdown','mdown','mkdn','txt','mdx','qmd']},{name:'所有文件',extensions:['*']}]
      });
      if (result.canceled || !result.filePath) return {canceled:true};
      dest = result.filePath;
      if (!path.extname(dest)) dest += '.md';
      if (asUtf8 && doc.file && actualPath(doc.file) === actualPath(dest)) throw Error('请为 UTF-8 副本选择另一个文件名。');
    }
    if (doc!==c.doc || !alive(c)) return {canceled:true};
    const other = findOpen(dest,c);
    if (other) throw Error('该文件已在另一个窗口打开。请先关闭它或选择其他文件名。');
    const old = doc.file;
    const rememberVersion=prefs.versions!==false && old && actualPath(old)===actualPath(dest) &&
      (text!==doc.base.text || force) && (!automatic || !c.lastVersion || Date.now()-c.lastVersion>60000);
    if (rememberVersion) {
      try {
        versions.remember(force && fs.existsSync(old)?new Document({file:old}):doc);
        c.lastVersion=Date.now();
      } catch {send(c,'notice','无法记录这次的本地历史版本。');}
    }
    const result=await writeCopy(c,doc,dest,request,force);
    if (!result) return {canceled:true};
    const {info,changes}=result;
    c.welcome=false;
    if (!c.root || !within(c.root,dest)) c.root=path.dirname(dest);
    discardDraft(doc);
    if (old!==dest) {remember(dest);refreshLibraries(c);}
    updateTitle(c);
    const saved = {...info,root:c.root};
    send(c,'saved',{...saved,text:result.text,changes,previousText:changes.length?text:undefined});
    return changes.length?{...saved,modifiedText:result.text}:saved;
  })();
  try { return await c.saving; } finally { c.saving=null; }
}

async function confirmTransition(c) {
  if (!alive(c)) return true;
  if (c.saving) await c.saving;
  if (!c.doc.dirty) return true;
  const doc = c.doc;
  const result = await dialog.showMessageBox(c.win,{
    type:'question',message:'要保存对“'+doc.info().name+'”所做的更改吗？',
    detail:'如果不保存，你的更改将丢失。',buttons:['保存','取消','不保存'],
    defaultId:0,cancelId:1,noLink:true
  });
  if (doc!==c.doc || result.response===1) return false;
  if (result.response===2) return true;
  const data=await c.win.webContents.executeJavaScript('window.studioSaveData()');
  const resultSave=await save(c,data);
  return !resultSave?.canceled && alive(c) && doc===c.doc &&
    (await c.win.webContents.executeJavaScript('window.studioSnapshot()'))===(resultSave.modifiedText??data.text);
}
async function closeWindow(c) {
  if (c.confirming || decidingQuit || c.transition) return;
  c.confirming=true;
  try {
    if (await confirmTransition(c) && alive(c)) {
      c.canClose=true;
      discardDraft(c.doc);
      c.win.close();
    }
  } finally { c.confirming=false; }
}
function findOpen(file,except) {
  const full = actualPath(file);
  return [...contexts.values()].find(c=>c!==except && c.doc.file && actualPath(c.doc.file)===full);
}
async function reopenEncoding(c,encoding) {
  if (!alive(c) || !c.doc.file || c.confirming || c.transition || decidingQuit) return;
  const original=c.doc, file=original.file;
  c.transition=c.readingEncoding=true;
  send(c,'encodingBusy',true);
  try {
    if (c.saving) await c.saving;
    if (!alive(c) || original!==c.doc || original.file!==file) return;
    // Decode before prompting. A bad guess must not discard the undo history,
    // alter the source bytes or trigger a save in the misidentified encoding.
    const next=docFor(file,encoding);
    const snapshot=()=>c.win.webContents.executeJavaScript('window.studioSnapshot()');
    const text=await snapshot();
    if (original.dirty || text!==original.base.text) {
      const answer=await dialog.showMessageBox(c.win,{
        type:'warning',message:'以 '+next.info().encoding+' 重新打开“'+original.info().name+'”？',
        detail:'重读会替换当前未保存的修改。你可以先把这些修改另存为独立的 UTF-8 副本。',
        buttons:['取消','另存 UTF-8 副本…','放弃修改并重读'],defaultId:0,cancelId:0,noLink:true
      });
      if (![1,2].includes(answer.response) || !alive(c) || original!==c.doc) return;
      if (answer.response===1) {
        const result=await dialog.showSaveDialog(c.win,{
          title:'另存当前修改的 UTF-8 副本',defaultPath:path.join(path.dirname(file),path.parse(file).name+'-UTF8.md'),
          filters:[{name:'Markdown',extensions:['md','markdown']}]
        });
        if (result.canceled || !result.filePath || !alive(c) || original!==c.doc) return;
        const dest=result.filePath+(path.extname(result.filePath)?'':'.md');
        if (findOpen(dest) || actualPath(dest)===actualPath(file))
          throw Error('请选择原文稿及其他已打开文稿以外的文件名。');
        const copy=original.detachedCopy();
        const data=await c.win.webContents.executeJavaScript('window.studioSaveData()');
        if (data.text!==text || !await writeCopy(c,copy,dest,{...data,asUtf8:true})) return;
      }
    }
    if (!alive(c) || c.doc!==original || await snapshot()!==text || next.changedOnDisk())
      throw Error('重读期间文稿发生变化，已保留当前编辑内容。');
    discardDraft(original);
    c.doc=next;
    c.line=c.anchor=undefined;
    c.images.clear();
    updateTitle(c);
    send(c,'load',payload(c));
    send(c,'notice','已按 '+next.info().encoding+' 重新打开');
  } finally {
    c.transition=c.readingEncoding=false;
    if (original===c.doc) send(c,'encodingBusy',false);
  }
}
async function openPath(file, options={}) {
  if (!file || committingQuit) return;
  const target = path.resolve(file);
  const {encoding, line, anchor, reload} = options;
  const existing = !reload && findOpen(target);
  if (existing) {
    focus(existing);
    if (encoding) return guard(existing,()=>reopenEncoding(existing,encoding));
    if (line || anchor) send(existing,'jump',{line,anchor});
    return;
  }
  const doc = docFor(target,encoding);
  const active = current();
  const c = options.reuse || (active?.welcome && !active.doc.dirty && !active.saving ? active : null);
  if (c && alive(c)) {
    if (c.confirming || c.transition) return;
    c.transition=true;
    try {
      if (!await confirmTransition(c) || !alive(c)) return;
      discardDraft(c.doc);
      c.doc=doc;
      c.images.clear();
      c.welcome=false;
      c.line=line;
      c.anchor=anchor;
      if (!c.root || !within(c.root,target)) c.root=path.dirname(target);
      remember(target);
      updateTitle(c);
      if (c.ready) send(c,'load',payload(c));
      focus(c);
    } finally { c.transition=false; }
  } else {
    create({doc,line,anchor,root:options.root});
  }
}
async function pickFile(c,encoding) {
  const opts = {title:'打开文稿',properties:['openFile','multiSelections'],
    filters:[{name:'Markdown 和文本',extensions:['md','markdown','mdown','mkdn','txt','qmd','mdx','mkd']},
      {name:'所有文件',extensions:['*']}]};
  const r = alive(c) ? await dialog.showOpenDialog(c.win,opts) : await dialog.showOpenDialog(opts);
  if (!r.canceled) for (const file of r.filePaths) await openPath(file,{encoding});
}
function openFolder(c, folder) {
  c.root=actualPath(folder);
  send(c,'folderChanged',c.root);
}
function create({doc=new Document(),root,line,anchor,welcome=false,tabParent}={}) {
  const win = new BrowserWindow({
    width:1120,height:830,minWidth:590,minHeight:390,show:false,
    title:'Markdown Studio',tabbingIdentifier:'com.markdownstudio.documents',titleBarStyle:'hiddenInset',trafficLightPosition:{x:16,y:14},
    backgroundColor:nativeTheme.shouldUseDarkColors?'#222327':'#ffffff',
    icon:path.join(__dirname,'assets','studio.png'),
    webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,
      nodeIntegration:false,sandbox:true,webSecurity:true,spellcheck:false,webviewTag:false,
      backgroundThrottling:true}
  });
  const id=win.webContents.id;
  const c={win,doc,welcome,root:root || (doc.file ? path.dirname(doc.file) : null),
    line,anchor,ready:false,canClose:false,queue:[],images:new Set()};
  contexts.set(id,c);
  updateTitle(c);
  if (doc.file) remember(doc.file);
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('will-attach-webview',e=>e.preventDefault());
  win.webContents.on('page-title-updated',e=>e.preventDefault());
  win.webContents.on('context-menu',(_e,p)=>contextMenu(win,p,(action)=>send(c,action)));
  win.webContents.on('render-process-gone',()=>{
    if (committingQuit || !alive(c)) return;
    c.ready=false;
    const recovered=getJson(draftPath(c.doc));
    if (recovered) c.doc=new Document({text:recovered.text,label:recovered.name+' · 已恢复',recovery:true});
    win.loadFile(entry);
  });
  win.on('enter-full-screen',()=>send(c,'fullscreen',true));
  win.on('leave-full-screen',()=>send(c,'fullscreen',false));
  win.on('focus',()=>{lastContext=c;send(c,'activated');});
  win.on('close',e=>{
    if (committingQuit || c.canClose) return;
    if (!c.doc.dirty && !c.saving && !c.confirming && !c.transition) return;
    e.preventDefault();
    guard(c,()=>closeWindow(c));
  });
  win.on('closed',()=>{
    if (c.doc.file && !committingQuit) { closedFiles.unshift(c.doc.file);closedFiles.length=Math.min(20,closedFiles.length); }
    contexts.delete(id);
    if (lastContext===c) lastContext=null;
  });
  win.once('ready-to-show',()=>{
    if (!alive(c)) return;
    if (alive(tabParent)) tabParent.win.addTabbedWindow(win);
    win.show();
  });
  win.loadFile(entry);
  if (!app.isPackaged && process.env.MD_DEVTOOLS==='1') win.webContents.openDevTools({mode:'detach'});
  return c;
}


function route(sender) {
  const c=contexts.get(sender.id);
  if (!alive(c) || sender!==c.win.webContents) throw Error('窗口已关闭。');
  return c;
}
function refreshLibraries(except) {
  for (const other of contexts.values()) if (other!==except) send(other,'refreshLibrary',{root:other.root,...other.doc.info()});
}
async function organize(c,request) {
  const {file,op}=request;
  const {inspect,manage}=require('./native/organize');
  const {dir,isRoot}=inspect(c.root,file);
  if (op==='copyPath') return clipboard.writeText(file);
  if (op==='open') return openPath(file,{root:c.root});
  const affected=[...contexts.values()].filter(ctx=>ctx.doc.file && within(file,ctx.doc.file));
  if (op==='trash') {
    if (isRoot || dir) throw Error('只能在这里移除 Markdown 文稿。');
    if (affected.length) throw Error('请先关闭这份文稿，再将其移到废纸篓。');
    const prompt=await dialog.showMessageBox(c.win,{type:'warning',message:'将“'+path.basename(file)+'”移到废纸篓？',
      buttons:['取消','移到废纸篓'],defaultId:0,cancelId:0});
    if (prompt.response===0) return;
    if (findOpen(file)) throw Error('请先关闭这份文稿。');
    await shell.trashItem(file);
    recent=recent.filter(f=>f!==file);
  } else {
    if (op==='rename' && affected.some(ctx=>ctx.saving || ctx.confirming || ctx.transition))
      throw Error('请等待当前保存操作结束。');
    const dest=manage(c.root,request);
    if (op==='rename') {
      const adjust=f=>f===file?dest:f.startsWith(file+path.sep)?path.join(dest,path.relative(file,f)):f;
      for (const other of contexts.values()) {
        if (other.root) other.root=adjust(other.root);
        if (other.doc.file) {other.doc.file=adjust(other.doc.file);updateTitle(other);}
      }
      recent=recent.map(adjust);
    }
    if (op==='newFile'||op==='duplicate') await openPath(dest,{root:c.root});
  }
  refreshLibraries();
  writePrefs();configureMenu();
}
const handlers = {
  initial: c=>({...payload(c),drafts:getDrafts().length}),
  ready: c=>{
    c.ready=true;
    for (const action of c.queue.splice(0)) send(c,...action);
    if (c.doc.id!==c.loadedId) send(c,'load',payload(c));
  },
  save,
  opened: c=>c.doc.file ? c.doc.changedOnDisk() : false,
  new: c=>{create({root:c.root});},
  newTab:c=>{create({root:c.root,tabParent:c});},
  reopen:async c=>{
    while (closedFiles.length) {
      const file=closedFiles.shift();
      if (fs.existsSync(file)) return openPath(file);
    }
    send(c,'notice','没有刚刚关闭的文件');
  },
  open: c=>pickFile(c),
  close: c=>c.win.close(),
  folder: async c=>{
    const r=await dialog.showOpenDialog(c.win,{properties:['openDirectory'],title:'打开文件夹'});
    if (!r.canceled) openFolder(c,r.filePaths[0]);
  },
  reopenEncoding: (c,{id,encoding})=>id===c.doc.id && guard(c,()=>reopenEncoding(c,encoding)),
  reload: c=>c.doc.file && openPath(c.doc.file,{reuse:c,reload:true,encoding:c.doc.base.encoding}),
  list: (c,dir)=>library.listFiles(c,dir),
  organize,
  search: (c,request)=>library.searchLibrary(c,request),
  openEntry: (c,{file,line,newWindow})=>{
    if (!markdownFile.test(file) || (!library.allowed(c,file) && !recent.includes(file))) throw Error('请从文件菜单打开此文稿。');
    return openPath(file,{reuse:newWindow ? null : c,line,root:c.root});
  },
  drop: async (c,items)=>{
    const result=[];
    for (const file of items) {
      if (!path.isAbsolute(file)) continue;
      if (fs.statSync(file).isDirectory()) openFolder(c,file);
      else if (markdownFile.test(file)) await openPath(file);
      else if (imageFile.test(file)) result.push({name:path.parse(file).name,link:library.insertImage(c,{file})});
    }
    return result;
  },
  reveal: (c,file)=>{
    const target = file || c.doc.file;
    if (target && (target===c.doc.file || library.allowed(c,target))) shell.showItemInFolder(target);
  },
  image: async (c,param)=>{
    if (param?.data) return library.insertImage(c,param);
    const r=await dialog.showOpenDialog(c.win,{properties:['openFile'],title:'插入图像',
      filters:[{name:'图像',extensions:['png','jpg','jpeg','gif','webp','svg','avif','bmp']}]});
    if (!r.canceled) return library.insertImage(c,{file:r.filePaths[0]});
  },
  link: async (c,href)=>{
    if (/^(https?:|mailto:)/i.test(href)) {
      const url=new URL(href);
      if (['https:','http:','mailto:'].includes(url.protocol)) return shell.openExternal(url.href);
      return;
    }
    const [rel,anchor]=href.split('#');
    const file=library.resolveLink(c,rel);
    if (!markdownFile.test(file) && !imageFile.test(file) && !/\.pdf$/i.test(file)) throw Error('不支持直接打开此类型的链接。');
    if (!library.allowed(c,file)) {
      const confirm=await dialog.showMessageBox(c.win,{message:'打开当前文件夹之外的文件？',detail:file,
        buttons:['取消','打开'],defaultId:0,cancelId:0});
      if (!confirm.response) return;
    }
    if (markdownFile.test(file)) await openPath(file,{anchor});
    else shell.showItemInFolder(file);
  },
  prefs: (c,patch)=>{
    prefs=Object.assign({},prefs,patch);
    writePrefs();
    for (const other of contexts.values()) if (other!==c) send(other,'preferences',patch);
  },
  drafts: ()=>getDrafts(),
  versions: c=>versions.list(c.doc.file),
  readVersion: (c,id)=>{
    const text=versions.read(c.doc.file,id);
    create({doc:new Document({text,label:c.doc.info().name+' · 历史副本',recovery:true}),root:c.root});
  },
  clearVersions: async c=>{
    const result=await dialog.showMessageBox(c.win,{type:'warning',message:'清除这篇文稿的本地历史版本？',
      detail:'当前文稿和原文件不会改变。清除后无法找回这些旧版本。',buttons:['取消','清除历史版本'],defaultId:0,cancelId:0});
    if (result.response===1) versions.clear(c.doc.file);
  },
  restore: (_c,id)=>{
    const draft=getDrafts().find(x=>x.id===id);
    if (!draft) return;
    const data=getJson(path.join(recoveryDir,draft.id));
    if (data) create({doc:new Document({text:data.text,label:data.name+' · 恢复副本',recovery:true})});
  },
  restoreLegacy: (_c,text)=>{create({doc:new Document({text,label:'1.0 草稿副本',recovery:true})});},
  manual: ()=>{create({doc:new Document({text:fs.readFileSync(path.join(__dirname,'assets/manual.md'),'utf8'),label:'快速入门'})});},
  example: async ()=>{
    const folder=path.join(app.getPath('userData'),'示例');
    fs.mkdirSync(folder,{recursive:true,mode:0o700});
    for (const name of ['正态分布.svg','读懂正态分布.md']) {
      const target=path.join(folder,name);
      if (!fs.existsSync(target)) fs.copyFileSync(path.join(__dirname,'示例',name),target,fs.constants.COPYFILE_EXCL);
    }
    return openPath(path.join(folder,'读懂正态分布.md'));
  },
  export: exportDocument,
  copy: (_c,{text,html})=>{if (html) clipboard.write({text,html}); else clipboard.writeText(text);},
  about: ()=>app.showAboutPanel()
};
ipcMain.handle('studio',async (e,key,value)=>{
  if (!Object.hasOwn(handlers,key)) throw Error('未知操作。');
  const c=route(e.sender);
  if (key==='initial') c.loadedId=c.doc.id;
  try { return {value:await handlers[key](c,value)}; }
  catch(error) { return {error:error.message}; }
});
ipcMain.on('dirty',(e,id,status)=>{
  const c=contexts.get(e.sender.id);
  if (!alive(c) || c.doc.id!==id) return;
  c.doc.dirty=!!status;
  if (status) c.welcome=false;
  else discardDraft(c.doc);
  updateTitle(c);
});
ipcMain.on('draft',(e,id,text)=>{
  const c=contexts.get(e.sender.id);
  if (alive(c) && c.doc.id===id && c.doc.dirty) guard(c,()=>saveDraft(c,text));
});
function fromSystem(file) {
  if (committingQuit || !file || !markdownFile.test(file)) return;
  if (launching) initialQueue.add(path.resolve(file));
  else guard(current(),()=>openPath(file));
}
function argsToFiles(args,cwd=process.cwd()) {
  return args.slice(1).filter(f=>!f.startsWith('-') && markdownFile.test(f) && fs.existsSync(path.resolve(cwd,f))).map(f=>path.resolve(cwd,f));
}
function welcomeWindow() {
  if (prefs.startBlank) return create();
  create({doc:new Document({text:fs.readFileSync(path.join(__dirname,'assets/manual.md'),'utf8'),label:'快速入门'}),welcome:true});
}
app.on('open-file',(e,file)=>{e.preventDefault();fromSystem(file);});
app.on('before-quit',e=>{
  if (committingQuit) return;
  if (![...contexts.values()].some(c=>c.doc.dirty || c.saving || c.confirming || c.transition)) {
    committingQuit=true;
    return;
  }
  e.preventDefault();
  if (decidingQuit) return;
  decidingQuit=true;
  (async()=>{
    const confirmed = new Map();
    try {
      for (const c of contexts.values()) {
        if (c.confirming || c.transition) return;
        if (!await guard(c,()=>confirmTransition(c))) return;
        if (alive(c)) {
          const discarded=c.doc.dirty ? await c.win.webContents.executeJavaScript('window.studioSnapshot()') : null;
          confirmed.set(c,{doc:c.doc,discarded});
        }
      }
      // A different window can still be edited while another window's save sheet is open.
      for (const c of contexts.values()) {
        const answer=confirmed.get(c);
        if (answer?.doc!==c.doc || c.saving || c.transition) return;
        if (c.doc.dirty && (answer.discarded===null ||
          await c.win.webContents.executeJavaScript('window.studioSnapshot()')!==answer.discarded)) {
          focus(c);
          send(c,'notice','退出确认期间这份文稿有新的修改，已保留所有窗口。');
          return;
        }
      }
      for (const {doc} of confirmed.values()) discardDraft(doc);
      committingQuit=true;
      app.quit();
    } finally { decidingQuit=false; }
  })().catch(error=>{if (current()) send(current(),'notice',error.message);});
});
app.on('window-all-closed',()=>{if(!committingQuit && !launching) app.quit();});
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance',(_event,args,cwd)=>{
    const files=argsToFiles(args,cwd);
    if (!files.length) focus(current());
    files.forEach(fromSystem);
  });
  app.whenReady().then(async()=>{
    const saved=getJson(preferencesPath,{});
    prefs=saved.prefs || {};
    recent=Array.isArray(saved.recent)?saved.recent.filter(x=>typeof x==='string'):[];
    app.setAboutPanelOptions({applicationName:'Markdown Studio',applicationVersion:app.getVersion(),
      copyright:'Markdown Studio  ·  本地写作与阅读',iconPath:path.join(__dirname,'assets/studio.png')});
    protocol.handle('studio-image',request=>library.imageResponse(contexts,request));
    require('electron').session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},
      (details,callback)=>callback({cancel:!(prefs.remote && details.resourceType==='image')}));
    require('electron').session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    nativeTheme.on('updated',()=>{for (const c of contexts.values()) send(c,'nativeTheme',nativeTheme.shouldUseDarkColors);});
    configureMenu();
    argsToFiles(process.argv).forEach(fromSystem);
    for (const file of initialQueue) await guard(null,()=>openPath(file));
    initialQueue.clear();
    launching=false;
    if (!contexts.size) welcomeWindow();
    app.on('activate',()=>{if (!contexts.size && !committingQuit) welcomeWindow();});
  });
}
