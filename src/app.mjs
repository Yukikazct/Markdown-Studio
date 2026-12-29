import {EditorState,Compartment,EditorSelection,Transaction} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightActiveLineGutter,placeholder} from '@codemirror/view';
import {history,historyKeymap,defaultKeymap,indentWithTab} from '@codemirror/commands';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {syntaxHighlighting,defaultHighlightStyle,indentUnit} from '@codemirror/language';
import {findNext,findPrevious,closeSearchPanel,searchPanelOpen} from '@codemirror/search';
import {imageReferences} from './image-references.mjs';
import {copyValue,pastedMarkdown} from './clipboard.mjs';
import {escapeHtml as esc,slugBase} from './model.mjs';
import {configureRenderer,renderMarkdown,enhance} from './render.mjs';
import {modelField,liveExtensions,actions,activate,replaceRange} from './live.mjs';
import {takeAction,writingKeys,selectionText} from './commands.mjs';
import {flushCell,pendingText,resetCell} from './table.mjs';
import {fillIcons} from './icons.mjs';
import {$,native,request,notice,report,menu,closePop,showStats,dialog,inputRow,selectRow,checkRow,shortcuts,quickOpen} from './ui.mjs';
import {sidebar} from './sidebar.mjs';
import {readerFind} from './reader-find.mjs';
import {findIn,searchExtension} from './find.mjs';
import {output} from './output.mjs';
import {Place,headingBefore,sectionFolding,revealAt,foldCurrent,unfoldAll} from './reading.mjs';

const modeNames={writing:'写作',source:'源码',preview:'阅读',split:'分栏'};
const defaults={
  theme:'light',size:16,leading:1.78,width:800,font:'sans',engine:'mathjax',remote:false,smartPaste:true,
  numberEquations:false,cjk:true,resume:true,progress:true,autoSave:false,versions:true,startBlank:false,paper:'A4',focusMode:false,typewriter:false
};
let rereading=false;
let doc,view,clean,side,prefs={...defaults},nativeDark=false;
let dirty=false,cellDirty=false,mode='writing',lastEdit='writing',loading=false,autosaveBlocked=false;
let draftTimer,statsTimer,previewTimer,saveTimer,positionFrame,syncFrame,activeSave,previewVersion=0;
const presentation=new Compartment();
const stats={};
const preview=$('preview'), reading=$('reading');
const place=new Place({doc:()=>doc,prefs:()=>prefs,view:()=>view,mode:()=>mode,jump:h=>h.line?jump(h):goHeading(h)});
const model=()=>view.state.field(modelField);
const snapshot=()=>pendingText(view.state.doc.toString());
window.studioSnapshot=snapshot;
function saveData(includeImages=true) {
  const text=snapshot();
  const images=includeImages && doc.path?imageReferences(text,cellDirty?null:model()):[];
  return {id:doc.id,text,images};
}
window.studioSaveData=saveData;
function setPreferences(patch,save=true) {
  Object.assign(prefs,patch);
  if (save) request('prefs',patch).catch(report);
}
function appearance(rerender=false) {
  const theme=prefs.theme==='auto'?(nativeDark?'dark':'light'):prefs.theme;
  const dark=['dark','blue'].includes(theme);
  const body=document.body;
  body.dataset.theme=theme;
  body.classList.toggle('dark',dark);
  body.classList.toggle('cjk',!!prefs.cjk);
  body.classList.toggle('focus-mode',!!prefs.focusMode);
  body.classList.toggle('typewriter',!!prefs.typewriter);
  const fonts={sans:'"Helvetica Neue",-apple-system,"PingFang SC",sans-serif',
    serif:'"Charter","Songti SC","STSong",serif',mono:'var(--mono)'};
  for (const [key,value] of Object.entries({
    'font-size':prefs.size+'px','leading':String(prefs.leading),'measure':prefs.width+'px','body-font':fonts[prefs.font]||fonts.sans
  })) body.style.setProperty('--'+key,value);
  configureRenderer({id:doc.id,remote:prefs.remote,dark,engine:prefs.engine,numberEquations:prefs.numberEquations});
  if (rerender && view) {
    const scroll=view.scrollDOM.scrollTop;
    if (mode==='writing') {
      view.dispatch({effects:presentation.reconfigure([])});
      view.dispatch({effects:presentation.reconfigure(modeExtension())});
    }
    view.requestMeasure();
    if (mode==='preview'||mode==='split') paintPreview();
    requestAnimationFrame(()=>view.scrollDOM.scrollTop=scroll);
  }
}
function modeExtension() {
  return mode==='writing' ? [
    EditorView.editorAttributes.of({class:'writing'}),liveExtensions(),sectionFolding,keymap.of(writingKeys)
  ] : [
    EditorView.editorAttributes.of({class:'source'}),lineNumbers(),highlightActiveLineGutter(),highlightActiveLine(),
    markdown({base:markdownLanguage}),syntaxHighlighting(defaultHighlightStyle),keymap.of([indentWithTab])
  ];
}
function metadata() {
  $('fileName').textContent=doc.name;
  $('title').title=doc.path || doc.name;
  $('unsaved').hidden=!dirty;
  $('encoding').textContent=doc.encoding;
  $('encoding').hidden=!doc.path;
  $('saveStatus').textContent=autosaveBlocked?'磁盘文件有修改':dirty?'未保存':doc.path?'已保存':'';
}
function updateDirty(force=false) {
  if (loading || !view || !clean) return;
  const value=doc.recovery||cellDirty||!view.state.doc.eq(clean);
  if (force || value!==dirty) {
    dirty=!!value;
    native.dirty(doc.id,dirty);
    metadata();
  }
  clearTimeout(draftTimer);clearTimeout(saveTimer);
  if (dirty) {
    draftTimer=setTimeout(()=>native.draft(doc.id,snapshot()),450);
    if (!rereading && prefs.autoSave && doc.path && !cellDirty && !autosaveBlocked)
      saveTimer=setTimeout(()=>save(false,false,true).catch(report),1300);
  }
}
function setClean(result) {
  if (result.id!==doc.id) return;
  const {text,changes,previousText,...meta}=result;
  if (changes?.length) {
    // Never replace input received while a native save sheet was open.
    if (snapshot()===previousText) {
      flushCell();
      view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});
    } else notice('另存期间有新编辑，已保留编辑内容。请核对图片路径。',5500);
  }
  const pathChanged=doc.path!==meta.path;
  Object.assign(doc,meta);place.repath(doc.path);
  clean=view.state.toText(text);
  autosaveBlocked=false;
  updateDirty(true);
  side.refresh();
  if (pathChanged) appearance(true);
}
async function save(saveAs=false,asUtf8=false,automatic=false) {
  flushCell();
  if (activeSave) {
    await activeSave;
    if (!dirty && !saveAs) return;
  }
  const id=doc.id;
  const promise=request('save',{...saveData(!automatic),saveAs,asUtf8,automatic});
  activeSave=promise;
  try {
    const result=await promise;
    if (!result || doc.id!==id) return;
    if (result.conflict) {
      autosaveBlocked=true;metadata();
      notice('磁盘上的文件有修改，自动保存已暂停。请按 ⌘ S 选择保存方式。',5500);
    } else if (!result.canceled) {
      if (!automatic) notice('已保存 '+result.name,1400);
    }
  } finally {if (activeSave===promise) activeSave=null;}
}
function calculateStats() {
  const text=view.state.doc.toString();
  const chars=text.replace(/\s/g,'').length;
  const source=model();
  let start=0;const pieces=[];
  for (const block of source.blocks) {
    if (!['FormulaBlock','CodeBlock','FencedCode','FrontMatter','ContentsBlock'].includes(block.name)) continue;
    pieces.push(text.slice(start,block.from));start=block.to;
  }
  pieces.push(text.slice(start));
  const prose=pieces.join('\n').replace(/!?\[([^\]]*)\]\([^\n)]*\)/g,'$1').replace(/<[^>\n]+>|\x60[^\x60\n]+\x60|\$[^$\n]+\$/g,' ');
  const han=prose.match(/\p{Script=Han}/gu)?.length||0;
  const words=prose.match(/[a-zA-Z]+(?:[’'-][a-zA-Z]+)*/g)?.length||0;
  stats['字符数（不含空白）']=chars.toLocaleString('zh-CN');
  stats['正文汉字']=han.toLocaleString('zh-CN');
  stats['英文单词']=words.toLocaleString('zh-CN');
  stats['独立公式']=source.equations.length;
  stats['段落']=text.split(/\n\s*\n/).filter(p=>p.trim()).length;
  stats['行数']=view.state.doc.lines;
  stats['标题']=model().headings.length;
  stats['阅读时间']=Math.max(1,Math.ceil(han/400+words/200))+' 分钟';
  $('count').textContent=chars.toLocaleString('zh-CN')+' 字';
  $('count').title='预计阅读 '+stats['阅读时间'];
}
function updateOutline() {
  side.headings(model().headings);
  track();
}
function onEdit(update) {
  if (loading || !view) return;
  if (update.docChanged) {
    updateDirty();
    clearTimeout(statsTimer);
    statsTimer=setTimeout(()=>{calculateStats();updateOutline();},110);
    if (mode==='split'||mode==='preview') {
      clearTimeout(previewTimer);
      previewTimer=setTimeout(paintPreview,95);
    }
  }
  if (update.selectionSet || update.docChanged || update.viewportChanged) {
    track(update.selectionSet);
    if (prefs.typewriter && update.selectionSet && update.view.hasFocus && mode==='writing' && !view.composing)
      requestAnimationFrame(()=>{
        if (view && prefs.typewriter && mode==='writing' && view.hasFocus)
          view.dispatch({effects:EditorView.scrollIntoView(view.state.selection.main.head,{y:'center'})});
      });
  }
}
function track(selection=false) {
  cancelAnimationFrame(positionFrame);
  positionFrame=requestAnimationFrame(()=>{
    if (!view || loading) return;
    const {head,from,to}=view.state.selection.main;
    const line=view.state.doc.lineAt(head);
    $('position').textContent=mode==='preview'?'':from!==to?'已选择 '+(to-from)+' 个字符':
      mode==='writing'?'':'第 '+line.number+' 行，第 '+(head-line.from+1)+' 列';
    const list=model().headings;
    let pos=head;
    if (mode==='preview') {
      side.select(place.previewIndex());return;
    }
    if (!selection) {
      const height=view.scrollDOM.scrollTop+Math.min(85,view.scrollDOM.clientHeight/4);
      pos=view.lineBlockAtHeight(height).from;
    }
    side.select(headingBefore(list,pos));
  });
}
async function paintPreview() {
  if (mode!=='preview' && mode!=='split') return;
  const id=++previewVersion,top=reading.scrollTop;
  preview.innerHTML=renderMarkdown(view.state.doc.toString(),model());
  place.previewHeaders=[...preview.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]')];
  reading.scrollTop=top;
  await enhance(preview);
  if (previewVersion===id) {readerFind.refresh();track();}
}
function goTo(pos,focus=true) {
  const at=Math.max(0,Math.min(view.state.doc.length,pos));
  if (mode==='preview') {
    const line=view.state.doc.lineAt(at).number;
    const blocks=[...preview.querySelectorAll('[data-line]')];
    const node=blocks.reverse().find(el=>+el.dataset.line<=line);
    if (node) node.scrollIntoView({block:'start'});
    else reading.scrollTop=0;
    return;
  }
  view.dispatch({selection:{anchor:at},effects:[...revealAt(view.state,at),EditorView.scrollIntoView(at,{y:'start',yMargin:35})]});
  if (focus) view.focus();
  track(true);
}
function goHeading(heading) {
  if (!heading) return;
  if (mode==='preview' || mode==='split') {
    const node=preview.querySelector('#'+CSS.escape(heading.id));
    if (node) node.scrollIntoView({block:'start'});
  }
  if (mode!=='preview') {
    const line=view.state.doc.lineAt(heading.from);
    goTo(heading.from+(line.text.match(/^#{1,6}[ \t]*/)?.[0].length||0));
  }
  side.select(model().headings.indexOf(heading),true);
}
function jump({line,anchor}) {
  if (line) goTo(view.state.doc.line(Math.min(view.state.doc.lines,Math.max(1,line))).from);
  else if (anchor) follow('#'+anchor);
}
function follow(href) {
  if (!href) return;
  if (/^www\./i.test(href)) href='https://'+href;
  if (!href.startsWith('#')) {request('link',href).catch(report);return;}
  let key=href.slice(1);
  try {key=decodeURIComponent(key);} catch {}
  const equation=model().equations.find(e=>e.id===key || (e.label && e.label===key));
  if (equation) {
    if (mode==='preview') preview.querySelector('#'+equation.id)?.scrollIntoView({block:'center'});
    else goTo(equation.from);
    return;
  }
  const entry=model().headings.find(h=>h.id===key || h.title===key)||model().headings.find(h=>h.id===slugBase(key));
  if (entry) {goHeading(entry);return;}
  const ref=model().references.get(key.toLowerCase());
  if (ref) return goTo(ref.from);
  const target=mode==='preview' && preview.querySelector('#'+CSS.escape(key));
  if (target) target.scrollIntoView({block:'start'});
  else notice('未找到对应的标题');
}
function syncScroll(fromEditor) {
  if (mode!=='split'||syncFrame) return;
  const source=fromEditor?view.scrollDOM:reading,target=fromEditor?reading:view.scrollDOM;
  syncFrame=requestAnimationFrame(()=>{
    const fraction=source.scrollTop/Math.max(1,source.scrollHeight-source.clientHeight);
    target.scrollTop=fraction*Math.max(0,target.scrollHeight-target.clientHeight);
    syncFrame=requestAnimationFrame(()=>syncFrame=0);
  });
}
function setMode(next,persist=true) {
  if (!Object.hasOwn(modeNames,next)) return;
  flushCell();
  const previous=mode;
  if (next!=='preview') readerFind.close();
  const oldScroller=mode==='preview'?reading:view?.scrollDOM;
  const ratio=oldScroller?oldScroller.scrollTop/Math.max(1,oldScroller.scrollHeight-oldScroller.clientHeight):0;
  mode=next;
  if (mode!=='preview') lastEdit=mode;
  document.body.dataset.view=mode;
  $('viewName').textContent=modeNames[mode];
  $('sourceBtn').classList.toggle('selected',mode==='source');
  if (view && previous!==mode) view.dispatch({effects:presentation.reconfigure(modeExtension())});
  if (view && (mode==='split'||mode==='preview')) paintPreview().catch(report);
  else preview.replaceChildren();
  if (persist) setPreferences({mode});
  if (view) {
    if (mode!=='preview') view.focus();
    requestAnimationFrame(()=>{
      if (!view) return;
      const scroller=mode==='preview'?reading:view.scrollDOM;
      if (previous!==mode) scroller.scrollTop=ratio*Math.max(0,scroller.scrollHeight-scroller.clientHeight);
      track();
    });
  }
}


function loadFile(data,first=false) {
  place.end();
  readerFind.close();
  loading=true;
  resetCell();
  clearTimeout(draftTimer);clearTimeout(saveTimer);clearTimeout(statsTimer);clearTimeout(previewTimer);
  previewVersion++;
  const {text,prefs:stored,dark,...meta}=data;
  doc=meta;
  nativeDark=dark;
  prefs={...defaults,...stored};
  if (first && !stored.theme && localStorage.getItem('markdown-studio-theme')==='dark') prefs.theme='dark';
  place.begin();
  if (!side) side=sidebar({getDocument:()=>doc,pref:setPreferences,jump:goHeading,place});
  if (view) {view.destroy();view=null;}
  if (doc.path && !doc.root) doc.root=doc.path.split('/').slice(0,-1).join('/');
  if (first) {
    setMode(!doc.path && (doc.recovery||!text)?'writing':prefs.mode||'writing',false);
    side.init(prefs);
  }
  side.reset();
  appearance();
  rereading=dirty=cellDirty=autosaveBlocked=false;
  const extensions=[
    actions.of({follow,copy:text=>request('copy',{text}).then(()=>notice('已复制')).catch(report),
      goTo:pos=>activate(view,pos),pending:flag=>{cellDirty=flag;updateDirty();}}),
    modelField,presentation.of(modeExtension()),history(),indentUnit.of('  '),
    EditorView.contentAttributes.of({spellcheck:'false','aria-label':'Markdown 编辑区','autocorrect':'off','autocapitalize':'off'}),
    EditorView.lineWrapping,placeholder('开始写作…'),searchExtension,
    keymap.of([...historyKeymap,...defaultKeymap,indentWithTab]),
    EditorView.updateListener.of(onEdit),
    EditorView.domEventHandlers({
      paste:e=>onPaste(e), drop:e=>e.dataTransfer?.files?.length>0,
      scroll:()=>{track();syncScroll(true);return false;}
    })
  ];
  const state=EditorState.create({doc:text,extensions});
  view=new EditorView({state,parent:$('editor')});
  clean=state.doc;
  loading=false;
  updateDirty(true);metadata();
  side.refresh();updateOutline();calculateStats();
  reading.scrollTop=0;
  if (mode==='preview'||mode==='split') paintPreview().catch(report);
  if (mode!=='preview') view.focus();
  if (mode==='writing' && !doc.line && !doc.anchor) {
    const marker=state.doc.line(1).text.match(/^#{1,6}[ \t]+/);
    if (marker) view.dispatch({selection:{anchor:marker[0].length}});
  }
  place.restore().catch(report);
  if (doc.line||doc.anchor) requestAnimationFrame(()=>jump(doc));
  if (doc.drafts) notice('有 '+doc.drafts+' 份未保存的文稿，可在「文件 → 恢复草稿」中取回。',5300);
}
function insert(text) {
  if (mode==='preview') setMode('writing');
  const {from,to}=view.state.selection.main;
  replaceRange(view,from,to,text);
}
function mdLink(label,url,image=false) {
  let dest=url.replaceAll('\\','/').replaceAll(' ','%20').replaceAll('(','%28').replaceAll(')','%29');
  if (image && !/^(https?:|data:)/.test(url)) dest=dest.replaceAll('#','%23');
  return (image?'!':'')+'['+label.replaceAll(']','\\]')+']('+dest+')';
}
async function addImage(file) {
  const id=doc.id;
  const input=file?{data:new Uint8Array(await file.arrayBuffer()),name:file.name}:null;
  const link=await request('image',input);
  if (id!==doc.id || !link) return;
  insert(mdLink(file?.name?.replace(/\.[^.]+$/,'')||'图像',link,true));
}
function onPaste(e) {
  if (e.target.closest('.cell-editor')) return false;
  const data=e.clipboardData;
  if (!data) return false;
  const image=[...data.files].find(f=>f.type.startsWith('image/'));
  if (image) {e.preventDefault();addImage(image).catch(report);return true;}
  const plain=data.getData('text/plain');
  if (mode==='writing' && prefs.smartPaste) {
    if (/^https?:\/\/[^\s]+$/.test(plain) && !view.state.selection.main.empty) {
      e.preventDefault();insert(mdLink(selectionText(view),plain));return true;
    }
    const html=data.getData('text/html');
    if (html && !html.includes('cm-line') && /<(?:h[1-6]|strong|em|table|ol|ul|blockquote|a\s|pre|img\s)/i.test(html)) {
      const text=pastedMarkdown(html);
      if (text.trim()) {e.preventDefault();insert(text);return true;}
    }
  }
  return false;
}
const themes={auto:'跟随系统',light:'简白',paper:'纸张',dark:'夜间',blue:'墨蓝'};
async function settings() {
  const bools={numberEquations:'为独立公式自动编号',cjk:'优化中文标点和中英文间距',resume:'重开文件时回到上次阅读位置',progress:'显示阅读进度和当前章节',smartPaste:'粘贴富文本时转换为 Markdown',remote:'允许加载远程图片',autoSave:'自动保存已命名文稿',versions:'保存本机历史版本',startBlank:'启动时新建空白文稿'};
  const values=await dialog('偏好设置',
    selectRow('主题','theme',themes,prefs.theme)+
    selectRow('正文字体','font',{sans:'系统无衬线',serif:'宋体与衬线',mono:'等宽字体'},prefs.font)+
    inputRow('字号','size',prefs.size,'type="number" min="12" max="32" required')+
    selectRow('行距','leading',{'1.5':'紧凑','1.78':'标准','2':'宽松'},prefs.leading)+
    selectRow('版心宽度','width',{680:'窄 · 680 px',800:'标准 · 800 px',960:'宽 · 960 px',1420:'超宽 · 1420 px'},prefs.width)+
    selectRow('数学公式','engine',{mathjax:'MathJax · 离线',katex:'KaTeX · 离线'},prefs.engine)+
    selectRow('PDF 纸张','paper',{A4:'A4',A5:'A5',Letter:'Letter'},prefs.paper)+
    Object.entries(bools).map(([k,label])=>checkRow(label,k,prefs[k])).join('')+
    '<small>无论是否开启自动保存，未保存的修改都会暂存为本机恢复草稿。历史版本在本机保留最近 10 份，适用于不超过 12 MB 的文稿。加载远程图片会访问图片所在的网站。</small>',
    {ok:'应用'});
  if (!values) return;
  for (const k in bools) values[k]=values[k]==='on';
  for (const k of ['size','leading','width']) values[k]=+values[k];
  setPreferences(values);appearance(true);track();updateDirty();
}
async function historyDialog() {
  if (!doc.path) return notice('文稿保存后才能查看历史版本');
  const list=await request('versions');
  if (!list.length) return notice('这篇文稿暂时没有已记录的旧版本');
  let id;
  await dialog('历史版本','<small>选择保存时间，打开当时的文稿副本。当前文稿不会被替换。</small><div class="matches"></div><button type="button" class="standard clear-history">清除历史版本…</button>',{
    noActions:true,init:(body,modal)=>{
      for (const entry of list) {
        const b=document.createElement('button');b.type='button';
        b.textContent=new Date(entry.date).toLocaleString('zh-CN')+'  ·  '+doc.name;
        b.onclick=()=>{id=entry.id;modal.close();};
        body.querySelector('.matches').append(b);
      }
      body.querySelector('.clear-history').onclick=()=>{id='clear';modal.close();};
    }
  });
  if (id==='clear') await request('clearVersions');
  else if (id) await request('readVersion',id);
}
async function recover() {
  const drafts=await request('drafts');
  const old=localStorage.getItem('markdown-studio-draft');
  if (old) drafts.push({id:'legacy',name:'1.0 版本最后一次缓存的内容'});
  if (!drafts.length) {notice('目前没有可恢复的草稿');return;}
  let selected;
  await dialog('恢复草稿','<small>草稿会在独立窗口作为未命名副本打开，不会覆盖原文稿。</small><div class="matches"></div>',{
    noActions:true,init:(body,modal)=>{
      const list=body.querySelector('.matches');
      for (const draft of drafts) {
        const b=document.createElement('button');b.type='button';
        const date=draft.date?new Date(draft.date).toLocaleString('zh-CN'):'';
        b.innerHTML='<strong>'+esc(draft.name)+'</strong><span>'+esc(date+' '+(draft.path||''))+'</span>';
        b.onclick=()=>{selected=draft.id;modal.close();};
        list.append(b);
      }
    }
  });
  if (selected==='legacy') await request('restoreLegacy',old);
  else if (selected) await request('restore',selected);
}
async function makeLink() {
  const selected=selectionText(view);
  const data=await dialog('插入链接',inputRow('文字','label',selected)+inputRow('目标','href','','required placeholder="https:// 或 #标题"'),{ok:'插入'});
  if (data) insert(mdLink(data.label||data.href,data.href));
}
function fileMenu() {
  menu($('moreBtn'),[
    ['FilePlus2','新建','new',null,'⌘ N'],['FolderOpen','打开文件夹…','folder',null,'⇧ ⌥ ⌘ O'],['FileSearch','快速打开…','quickOpen',null,'⇧ ⌘ O'],
    ['Save','另存为…','saveAs',null,'⇧ ⌘ S'],null,
    ['ListTree','跳转到章节…','chapters',null,'⇧ ⌘ J'],['Bookmark','切换章节书签','bookmark',null,'⇧ ⌘ B'],null,
    ['Table2','插入表格…','table',null,'⌥ ⌘ T'],['ImagePlus','插入图片…','image',null,'⌃ ⌘ I'],
    ['ListTree','插入文内目录','toc'],['Replace','查找和替换…','replace',null,'⌥ ⌘ F'],null,
    ['FileDown','导出 PDF…','export','pdf'],['FileCode2','导出 HTML…','export','html'],
    ['FileOutput','导出 Word…','export','docx'],null,
    ['Sun','切换明暗主题','toggleDark'],['Settings2','偏好设置…','settings',null,'⌘ ,'],
    ['CircleHelp','快捷键','shortcuts']
  ],dispatch);
}
function viewsMenu() {
  menu($('viewBtn'),[
    ...Object.entries(modeNames).map(([key,name],i)=>[key===mode?'Check':['PenLine','CodeXml','BookOpen','Columns2'][i],
      name+'模式','mode',key,key==='source'?'⌘ /':key==='preview'?'⇧ ⌘ E':'']),null,
    [prefs.focusMode?'Check':'Focus','专注模式','focusMode',null,'F8'],
    [prefs.typewriter?'Check':'TextCursor','打字机模式','typewriter',null,'F9']
  ],dispatch);
}


async function command(action,param) {
  switch(action) {
    case 'load':return loadFile(param);
    case 'notice':return notice(param,5500);
    case 'refreshLibrary':
      if (doc.id===param.id) {
        const changePath=doc.path!==param.path;
        Object.assign(doc,param);place.repath(doc.path);metadata();side.refresh();
        if (changePath) appearance(true);
      }
      return;
    case 'activated':
      if(side.current()==='files')side.refresh();
      if (doc.path && !dirty && !activeSave && !loading && await request('opened') && !dirty)
        notice('文件在磁盘上已更改。可以通过「文件 → 从磁盘重新载入」查看最新内容。',4600);
      return;
    case 'encodingBusy':
      rereading=param;
      clearTimeout(saveTimer);
      if (!param) updateDirty();
      return;
    case 'saved':return setClean(param);
    case 'jump':return jump(param);
    case 'fullscreen':document.body.classList.toggle('fullscreen',param);return;
    case 'folderChanged':
      doc.root=param;side.change('files');side.refresh();return;
    case 'preferences':
      setPreferences(param,false);
      if (Object.keys(param).some(k=>!['sideTab','sideVisible','sideWidth','flat','mode'].includes(k))) appearance(true);
      return;
    case 'nativeTheme':nativeDark=param;if(prefs.theme==='auto')appearance(true);return;
  }
  const active=document.activeElement;
  if (action==='undo'||action==='redo') {
    if (active?.matches('input,textarea')) {document.execCommand(action);return;}
  }
  if ($('modal').open) return;
  switch(action) {
    case 'save':return save();
    case 'saveAs':case 'saveUtf8':return save(true,action==='saveUtf8');
    case 'open':case 'new':case 'newTab':case 'reopen':case 'folder':case 'manual':case 'example':case 'reveal':case 'about':return request(action);
    case 'reloadFile':if(!doc.path)return notice('当前文稿还未保存');return request('reload');
    case 'menu':return fileMenu();
    case 'views':return viewsMenu();
    case 'encoding':
      if (!doc.path) return notice('当前文稿还未保存');
      return menu($('encoding'),[
        ['UTF-8','utf8'],['GB18030 / GBK','gb18030'],['Big5','big5'],['UTF-16 LE','utf16le'],['UTF-16 BE','utf16be']
      ].map(([label,key])=>[label.startsWith(doc.encoding.replace(/ BOM$/,''))?'Check':'FileText',label,'reopenEncoding',key]),dispatch);
    case 'reopenEncoding':return request('reopenEncoding',{id:doc.id,encoding:param});
    case 'mode':return setMode(param);
    case 'toggleSource':return setMode(mode==='source'?'writing':'source');
    case 'togglePreview':return setMode(mode==='preview'?lastEdit:'preview');
    case 'sidebar':return side.toggle();
    case 'outline':case 'files':return side.change(action);
    case 'fileList':return side.change('files',true,true);
    case 'find':case 'replace':
      if (mode==='preview' && action==='find') return readerFind.show();
      if (mode==='preview') setMode('writing',false);
      findIn(view,action==='replace');return;
    case 'nextMatch':return mode==='preview'?readerFind.move(1):findNext(view);
    case 'prevMatch':return mode==='preview'?readerFind.move(-1):findPrevious(view);
    case 'quickOpen':case 'folderSearch':return quickOpen(action==='folderSearch',doc);
    case 'shortcuts':return shortcuts();
    case 'recover':return recover();
    case 'versions':return historyDialog();
    case 'settings':return settings();
    case 'theme':setPreferences({theme:param});appearance(true);return;
    case 'toggleDark':return command('theme',document.body.classList.contains('dark')?'light':'dark');
    case 'zoomIn':case 'zoomOut':case 'zoomReset':
      setPreferences({size:action==='zoomReset'?16:Math.min(32,Math.max(12,prefs.size+(action==='zoomIn'?1:-1)))});
      appearance();view.requestMeasure();return;
    case 'focusMode':case 'typewriter':
      if (mode!=='writing') setMode('writing');
      setPreferences({[action]:!prefs[action]});appearance();
      view.requestMeasure();
      if (action==='typewriter') requestAnimationFrame(()=>{
        if (mode==='writing') view.dispatch({effects:EditorView.scrollIntoView(view.state.selection.main.head,{y:prefs.typewriter?'center':'nearest'})});
      });
      notice((action==='focusMode'?'专注模式':'打字机模式')+(prefs[action]?'已开启':'已关闭'));return;
    case 'stats':
      calculateStats();return showStats({...stats,'文件编码':doc.encoding,'换行符':doc.eol});
    case 'chapters':return place.pick();
    case 'bookmark':return side.starCurrent();
    case 'prevSection':case 'nextSection': {
      const list=model().headings;
      const next=place.index+(action==='prevSection'?-1:1);
      if (list[next]) goHeading(list[next]);
      else notice(next<0?'已经是第一节':'已经是最后一节');
      return;
    }
    case 'foldSection':case 'expandSections':
      if (mode!=='writing') setMode('writing');
      return action==='foldSection'?foldCurrent(view):unfoldAll(view);
    case 'gotoLine': {
      const data=await dialog('跳转到行',inputRow('行号','n',String(view.state.doc.lineAt(view.state.selection.main.head).number),
        'type="number" min="1" required max="'+view.state.doc.lines+'"'),{ok:'前往'});
      if (data) jump({line:+data.n});
      return;
    }
    case 'copyMarkdown':case 'copyHtml':case 'copyAllMarkdown':case 'copyAllHtml': {
      const all=action.startsWith('copyAll');
      const text=copyValue({view,mode,preview,snapshot},all,action.endsWith('Html'));
      if (!text) return notice(all?'文稿为空':'请先在正文中选择要复制的内容，公式需完整选中');
      await request('copy',{text});notice(all?'已复制全文':'已复制选区');return;
    }
    case 'print':case 'export':flushCell();return output(doc,snapshot(),action==='print'?'print':param,prefs);
  }
  if (mode==='preview') {notice('当前是阅读模式，切回写作后即可编辑。');return;}
  flushCell();
  if (action==='link') return makeLink();
  if (action==='image') return addImage();
  if (action==='table') {
    const data=await dialog('插入表格',inputRow('数据行数','rows','3','type="number" min="1" max="200" required')+
      inputRow('列数','cols','3','type="number" min="1" max="30" required'),{ok:'插入'});
    if (data) takeAction(view,'newTable',{rows:+data.rows,cols:+data.cols});
    return;
  }
  takeAction(view,action,param);
}
function dispatch(action,value) {command(action,value).catch(report);}
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-action]');
  if (target) {dispatch(target.dataset.action);return;}
  const link=e.target.closest('a,[data-link]');
  if (link) {
    e.preventDefault();
    const href=link.getAttribute('href')||link.dataset.link;
    if (href && (mode==='preview'||link.closest('#reading,.toc,.eq-link')||e.metaKey||e.ctrlKey)) follow(href);
    else if (href && link.tagName==='A') notice('按住 ⌘ 点击即可打开链接');
  }
});
document.addEventListener('keydown',e=>{
  if (e.isComposing || $('modal').open) return;
  if (e.key==='Escape' && searchPanelOpen(view.state)) {
    e.preventDefault();closeSearchPanel(view);view.focus();
  }
});
reading.addEventListener('scroll',()=>{if(mode==='preview')track();else syncScroll(false);},{passive:true});
window.addEventListener('pagehide',()=>place.end());
window.addEventListener('blur',()=>{place.remember();closePop();if(dirty && !loading) native.draft(doc.id,snapshot());});
let dragCounter=0;
document.addEventListener('dragenter',e=>{
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();dragCounter++;document.body.classList.add('drop-active');
});
document.addEventListener('dragleave',()=>{
  if (--dragCounter<=0) {dragCounter=0;document.body.classList.remove('drop-active');}
});
document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
document.addEventListener('drop',e=>{
  dragCounter=0;document.body.classList.remove('drop-active');
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();e.stopPropagation();
  const paths=native.dropPaths([...e.dataTransfer.files]);
  const id=doc.id;
  request('drop',paths).then(items=>{
    if (items?.length && doc.id===id) insert(items.map(({link,name})=>mdLink(name,link,true)).join('\n\n'));
  }).catch(report);
},true);
async function main() {
  fillIcons();
  native.onCommand(dispatch);
  loadFile(await request('initial'),true);
  await request('ready');
}
main().catch(report);
