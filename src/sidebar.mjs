import {$,request,report,menu,dialog,inputRow} from './ui.mjs';
import {icon} from './icons.mjs';

export function sidebar({getDocument,pref,jump,place}) {
  let tab='outline',visible=true,width=228,headings=[],active=-1;
  let flat=false,version=0;
  const collapsed=new Set(),expanded=new Set();
  const setWidth=v=>{
    width=Math.max(185,Math.min(425,innerWidth-380,v));
    document.body.style.setProperty('--sidebar-width',width+'px');
  };
  const toggle=flag=>{
    visible=flag;
    document.body.classList.toggle('no-sidebar',!flag);
    $('sidebarBtn').classList.toggle('selected',flag);
    $('sidebarBtn').setAttribute('aria-expanded',String(flag));
  };
  const query=()=>$('sideField').hidden?'':$('sideInput').value.trim().toLowerCase();
  function row({depth,label,branch,open,click,disclose,level,active,ico}) {
    const item=document.createElement('div');
    item.className='tree-row';
    item.style.setProperty('--depth',String(depth));
    item.role='treeitem';
    item.tabIndex=0;
    item.title=label;
    if(level) item.setAttribute('aria-level',String(level));
    if (branch) item.setAttribute('aria-expanded',String(open));
    const twisty=document.createElement('span');
    twisty.className='twisty';
    if (branch) {
      twisty.append(icon(open?'ChevronDown':'ChevronRight',13));
      twisty.onclick=e=>{e.stopPropagation();disclose();};
    }
    item.append(twisty);
    if (ico) item.append(icon(ico,14));
    const text=document.createElement('span');text.className='row-title';text.textContent=label;
    item.append(text);item.onclick=click;
    item.onkeydown=e=>{
      if (['Enter',' '].includes(e.key)) {e.preventDefault();click(e);}
      if (e.key==='ArrowDown') {e.preventDefault();item.nextElementSibling?.focus();}
      if (e.key==='ArrowUp') {e.preventDefault();item.previousElementSibling?.focus();}
      if (branch && ((open && e.key==='ArrowLeft')||(!open && e.key==='ArrowRight'))) {e.preventDefault();disclose();}
    };
    item.classList.toggle('active',!!active);
    return item;
  }
  const outline=$('outline');
  let filtered=[],virtual=false,onlyStars=false,windowStart=-1;
  const rowHeight=29;
  function star(h) {
    place.toggle(h);
    paintOutline();
  }
  function renderWindow(refresh=false) {
    if (!filtered.length) return;
    const start=virtual?Math.max(0,Math.min(filtered.length-1,Math.floor(outline.scrollTop/rowHeight)-12)):0;
    if (!refresh && windowStart===start) return;
    windowStart=start;
    const end=virtual?Math.min(filtered.length,start+Math.ceil(outline.clientHeight/rowHeight)+26):filtered.length;
    const frag=document.createDocumentFragment(),term=query();
    const pad=n=>{
      if (n<=0) return;
      const empty=document.createElement('div');empty.style.height=n*rowHeight+'px';
      empty.ariaHidden='true';frag.append(empty);
    };
    pad(start);
    for (let n=start;n<end;n++) {
      const i=filtered[n],h=headings[i];
      if (!h) continue;
      const disclose=()=>{
        if (collapsed.has(h.id)) collapsed.delete(h.id);
        else collapsed.add(h.id);
        paintOutline();
      };
      const branch=h.branch && !term && !onlyStars;
      const item=row({depth:term||onlyStars?0:h.depth,label:h.title,branch,level:h.level,open:!collapsed.has(h.id),
        disclose,click:()=>{select(i,true);jump(headings[i]);},active:active===i});
      item.dataset.index=String(i);
      item.setAttribute('aria-setsize',filtered.length);
      item.setAttribute('aria-posinset',n+1);
      const saved=place.stars.has(h.id);
      const pin=document.createElement('button');
      pin.type='button';pin.title=saved?'取消章节书签':'标记这一章';
      pin.ariaLabel=pin.title;pin.tabIndex=-1;
      pin.className='pin'+(saved?' pinned':'');
      pin.append(icon('Bookmark',13));
      pin.onclick=e=>{e.stopPropagation();star(h);};
      item.append(pin);
      item.oncontextmenu=e=>{e.preventDefault();star(h);};
      frag.append(item);
    }
    pad(filtered.length-end);
    outline.replaceChildren(frag);
  }
  outline.addEventListener('scroll',()=>{if(virtual)renderWindow();},{passive:true});
  new ResizeObserver(()=>{if(virtual)renderWindow(true);}).observe(outline);
  function paintOutline() {
    const term=query(),hidden=new Set();
    filtered=[];
    headings.forEach((h,i)=>{
      if (onlyStars && !place.stars.has(h.id)) return;
      if (term && !h.title.toLowerCase().includes(term)) return;
      if (!term && !onlyStars && (hidden.has(h.parent)||collapsed.has(headings[h.parent]?.id))) {hidden.add(i);return;}
      filtered.push(i);
    });
    virtual=filtered.length>140;
    if (!filtered.length) {
      outline.innerHTML='<div class="empty">'+(term?'没有符合的标题':onlyStars?'还没有章节书签<br>在大纲中点击书签图标即可添加':'暂无标题<br>输入 # 和空格创建标题')+'</div>';
    } else renderWindow(true);
    $('sideControl').title=collapsed.size?'全部展开':'全部折叠';
    $('sideControl').disabled=onlyStars;
    $('bookmarks').classList.toggle('selected',onlyStars);
    $('bookmarks').title=onlyStars?'显示全部章节':'只看书签';
  }
  $('bookmarks').onclick=()=>{onlyStars=!onlyStars;outline.scrollTop=0;paintOutline();select(active,true);};
  function select(i,force=false) {
    place.watch(i);
    if (i===active && !force) return;
    active=i;
    if (!visible || tab!=='outline') return;
    outline.querySelector('.active')?.classList.remove('active');
    // Hover protects a manually browsed outline from passive tracking.
    // An explicit chapter jump must reveal its target even under the pointer.
    const reveal=force||!outline.matches(':hover');
    if (virtual && reveal) {
      const index=filtered.indexOf(i);
      if (index>=0) {
        const top=index*rowHeight;
        if (top<outline.scrollTop || top>outline.scrollTop+outline.clientHeight-rowHeight-12) {
          outline.scrollTop=Math.max(0,top-outline.clientHeight/2);
          renderWindow();
        }
      }
    }
    const item=outline.querySelector('[data-index="'+i+'"]');
    if (item) {
      item.classList.add('active');
      if (!virtual && reveal) {
        const y=item.offsetTop-outline.scrollTop-outline.offsetTop;
        if (y<0 || y>outline.clientHeight-rowHeight) item.scrollIntoView({block:'nearest'});
      }
    }
  }
  function fileActions(anchor,entry) {
    const {name,file,dir,root}=entry;
    const commands=[
      ...(!dir?[['FileText','打开','open'],['Copy','复制文稿…','duplicate'],null]:[]),
      ['FilePlus2','新建文稿…','newFile'],['Folder','新建文件夹…','newFolder'],
      ...(!root?[['PenLine','重命名…','rename']]:[]),
      ['Copy','复制路径','copyPath'],['FolderOpen','在访达中显示','reveal'],
      ...(!dir?[null,['Trash2','移到废纸篓…','trash']]:[])
    ];
    menu(anchor,commands,async op=>{
      try {
        if (op==='reveal') return await request('reveal',file);
        let next;
        if (['newFile','newFolder','rename','duplicate'].includes(op)) {
          const title=commands.find(cmd=>cmd?.[2]===op)[1].slice(0,-1);
          const initial=op==='newFile'?'未命名.md':op==='newFolder'?'未命名文件夹':
            op==='rename'?name:name.replace(/(\.[^.]+)$/,' 副本$1');
          const data=await dialog(title,inputRow('名称','name',initial,'required maxlength="220"'),{ok:op==='rename'?'重命名':'创建'});
          if (!data || data.name===name && op==='rename') return;
          next=data.name;
        }
        await request('organize',{file,op,name:next});
        if (dir) expanded.add(file);
        paintFiles().catch(report);
      } catch(error) {report(error);}
    });
  }
  $('folderBtn').oncontextmenu=e=>{
    e.preventDefault();
    const file=getDocument().root;
    if (file) fileActions($('folderBtn'),{dir:true,root:true,file,name:file.split('/').pop()});
  };
  async function paintFiles() {
    const id=++version,doc=getDocument(),root=doc.root,term=query();
    const node=$('files'),frag=document.createDocumentFragment();
    if (!root) {
      node.innerHTML='<div class="empty">选择一个文稿文件夹<br><button class="standard" data-action="folder">打开文件夹…</button></div>';
      return;
    }
    const add=async(entry,depth=0)=>{
      const open=expanded.has(entry.file);
      const disclose=()=>{if(open) expanded.delete(entry.file);else expanded.add(entry.file);paintFiles().catch(report);};
      const item=row({depth,label:entry.name,branch:entry.dir,ico:entry.dir?(open?'FolderOpen':'Folder'):'FileText',
        open,disclose,active:entry.file===doc.path,click:entry.dir?disclose:e=>{
          request('openEntry',{file:entry.file,newWindow:e.metaKey||e.ctrlKey}).catch(report);
        }});
      item.title=entry.relative||entry.file;
      item.oncontextmenu=e=>{e.preventDefault();fileActions(item,entry);};
      frag.append(item);
      if (open && entry.dir && id===version) {
        for (const child of await request('list',entry.file)) await add(child,depth+1);
      }
    };
    const entries=flat||term?await request('search',{query:term}):await request('list',root);
    for (const entry of entries) {if(id!==version)return;await add(entry);}
    if (id!==version) return;
    node.replaceChildren(frag);
    if (!node.childElementCount) node.innerHTML='<div class="empty">没有匹配的 Markdown 文件</div>';
  }
  const paint=()=>tab==='outline'?paintOutline():paintFiles().catch(report);
  const change=(next,persist=true,asList=false)=>{
    const hidden=tab!==next;
    tab=next;
    flat=asList;
    if (hidden) { $('sideField').hidden=true;$('sideInput').value=''; }
    $('bookmarks').hidden=tab!=='outline';$('sideControl').disabled=false;
    $('outline').hidden=tab!=='outline';$('files').hidden=tab!=='files';
    $('outlineTab').classList.toggle('current',tab==='outline');$('filesTab').classList.toggle('current',tab==='files');
    $('sideControl').replaceChildren(icon(tab==='outline'?'ChevronsDownUp':flat?'ListTree':'List',15));
    $('sideControl').title=tab==='outline'?'全部折叠':flat?'文件树':'文件列表';
    $('sideSearch').title=$('sideInput').placeholder=tab==='outline'?'筛选标题':'筛选文件';
    if(persist) {toggle(true);pref({sideVisible:true,sideTab:tab,flat});}
    paint();
    if (tab==='outline' && headings.length) select(active,true);
  };
  $('sideSearch').onclick=()=>{
    const field=$('sideField');field.hidden=!field.hidden;
    if (!field.hidden) $('sideInput').focus();
    paint();
  };
  $('sideInput').oninput=paint;
  $('sideInput').onkeydown=e=>{
    if (e.key==='Escape') {$('sideField').hidden=true;$('sideInput').value='';paint();}
    if (e.key==='Enter') $(tab).querySelector('.tree-row')?.click();
  };
  $('sideControl').onclick=()=>{
    if (tab==='files') change(tab,true,!flat);
    else {
      if (collapsed.size) collapsed.clear();
      else headings.forEach(h=>{if(h.branch)collapsed.add(h.id);});
      paintOutline();
    }
  };
  $('grip').onpointerdown=e=>{
    const grip=$('grip');grip.setPointerCapture(e.pointerId);
    grip.onpointermove=ev=>setWidth(ev.clientX);
    grip.onlostpointercapture=()=>{grip.onpointermove=null;pref({sideWidth:width});};
  };
  window.addEventListener('resize',()=>setWidth(width));
  return {
    init(p){setWidth(p.sideWidth||228);toggle(p.sideVisible!==false);change(p.sideTab==='files'?'files':'outline',false,!!p.flat);},
    change,select,
    starCurrent(){const h=headings[active];if(h)star(h);},
    toggle(){toggle(!visible);pref({sideVisible:visible});},
    refresh(){
      const doc=getDocument();
      $('folderName').textContent=doc.root?.split('/').pop() || '打开文件夹';
      $('folderBtn').title=doc.root||'打开文件夹';
      if (tab==='files') paintFiles().catch(report);
    },
    reset(){onlyStars=false;filtered=[];windowStart=-1;outline.scrollTop=0;collapsed.clear();active=-1;headings=[];$('sideInput').value='';},
    headings(next){
      const redraw=!headings.length || next.length!==headings.length ||
        next.some((h,i)=>h.title!==headings[i].title || h.level!==headings[i].level);
      headings=next; // Update source offsets even when labels did not change.
      if (redraw && tab==='outline') paintOutline();
    },
    current(){return tab;}
  };
}
