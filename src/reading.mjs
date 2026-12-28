import {EditorView} from '@codemirror/view';
import {codeFolding,foldService,foldGutter,foldedRanges,unfoldEffect,toggleFold,unfoldAll} from '@codemirror/language';
import {modelField} from './live.mjs';
import {icon} from './icons.mjs';
import {$,notice,dialog} from './ui.mjs';

export function headingBefore(list,pos) {
  let lo=0,hi=list.length;
  while (lo<hi) {const mid=(lo+hi)>>1;if(list[mid].from<=pos)lo=mid+1;else hi=mid;}
  return list.length?Math.max(0,lo-1):-1;
}
const foldableSection=foldService.of((state,from,to)=>{
  const list=state.field(modelField).headings;
  const h=list[headingBefore(list,from)];
  if (!h || h.from!==from || h.to<from) return null;
  const end=h.end ?? state.doc.length;
  if (end<=h.to+1) return null;
  return {from:h.to,to:end};
});
export const sectionFolding=[
  foldableSection,
  codeFolding({placeholderText:' ··· '}),
  foldGutter({markerDOM:open=>{
    const marker=document.createElement('span');
    marker.title=open?'折叠这一节':'展开这一节';
    marker.className=open?'fold-open':'fold-closed';
    marker.append(icon(open?'ChevronDown':'ChevronRight',14));
    return marker;
  }})
];
export function revealAt(state,pos) {
  const effects=[];
  foldedRanges(state).between(pos,pos,(from,to)=>{
    if (pos>from && pos<=to) effects.push(unfoldEffect.of({from,to}));
  });
  return effects;
}
export function foldCurrent(view) {
  const list=view.state.field(modelField).headings;
  const entry=list[headingBefore(list,view.state.selection.main.head)];
  if (!entry) return;
  view.dispatch({selection:{anchor:entry.from},scrollIntoView:true});
  toggleFold(view);
}
export {unfoldAll};

const readingKey='studio-reading-v1';
function entries() {
  try {
    const items=JSON.parse(localStorage.getItem(readingKey)||'[]');
    return Array.isArray(items)?items:[];
  } catch {return [];}
}
function record(file,patch) {
  if (!file) return;
  try {
    const stored=entries();
    const found=stored.find(item=>item.file===file);
    const next=[{...found,...patch,file},...stored.filter(item=>item.file!==file)];
    localStorage.setItem(readingKey,JSON.stringify(next.filter((item,i)=>i<120||item.stars?.length)));
  } catch {}
}
export class Place {
  constructor({doc,prefs,view,mode,jump}) {
    Object.assign(this,{doc,prefs,view,mode,jump});
    this.stars=new Set();
    this.index=-1;
    this.restoreId=0;
    this.file=null;
    this.previewHeaders=[];
    this.restoring=false;
    this.enabled=false;
  }
  begin() {
    this.restoreId++;
    clearTimeout(this.timer);
    this.file=this.doc().path;
    const value=this.file?entries().find(item=>item.file===this.file):null;
    this.stars=new Set(value?.stars||[]);
    this.index=-1;
    this.previewHeaders=[];
    this.pending=this.prefs().resume ? value?.position:null;
    this.restoring=!!this.pending;
    this.enabled=true;
  }
  repath(path) {
    if (this.file===path) return;
    this.file=path;
    record(path,{stars:[...this.stars]});
  }
  watch(index) {
    const v=this.view(),prefs=this.prefs(),reading=this.mode()==='preview';
    if (!v||!this.enabled) return;
    const el=reading?$('reading'):v.scrollDOM;
    const range=el.scrollHeight-el.clientHeight;
    const percent=range>0?Math.min(100,Math.max(0,Math.round(el.scrollTop*100/range))):0;
    this.index=index;
    const list=v.state.field(modelField).headings,h=list[index];
    const visible=prefs.progress && range>el.clientHeight*.4;
    $('progress').hidden=!visible;
    $('progressBar').style.transform='scaleX('+percent/100+')';
    $('chapter').hidden=!visible || !h;
    const title=h?.title || '';
    if ($('chapterName').textContent!==title) $('chapterName').textContent=title;
    $('percent').hidden=!visible;
    if ($('percent').textContent!==percent+'%') $('percent').textContent=percent+'%';
    $('chapter').title=h?'跳转到章节 · '+h.title:'跳转到章节';
    $('chapter').classList.toggle('bookmarked',this.stars.has(h?.id));
    if (this.file && prefs.resume && !this.restoring) {
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>this.remember(),350);
    }
  }
  remember() {
    clearTimeout(this.timer);
    const v=this.view();
    if (!this.file || !this.enabled || !v || !this.prefs().resume || this.restoring) return;
    const reading=this.mode()==='preview';
    const scroller=reading?$('reading'):v.scrollDOM;
    const top=scroller.scrollTop;
    const list=v.state.field(modelField).headings;
    let line=1,offset=0;
    if (reading) {
      const rootTop=scroller.getBoundingClientRect().top;
      const elements=[...$('preview').querySelectorAll('[data-line]')];
      const item=elements.findLast(el=>el.getBoundingClientRect().top<=rootTop+70);
      if (item) {line=Number(item.dataset.line)||1;offset=item.getBoundingClientRect().top-rootTop;}
    } else {
      // Anchor to the first visible section even when the top margin is a blank line.
      const block=v.lineBlockAtHeight(Math.max(0,top-v.documentPadding.top+70));
      line=v.state.doc.lineAt(block.from).number;
      offset=block.top+v.documentPadding.top-top;
    }
    const section=list[headingBefore(list,v.state.doc.line(Math.max(1,Math.min(line,v.state.doc.lines))).from)];
    const delta=section?line-v.state.doc.lineAt(section.from).number:0;
    const position=top<28?null:{line,section:section?.id,delta,offset};
    record(this.file,{position,stars:[...this.stars]});
  }
  end() {this.remember();this.enabled=false;this.restoreId++;}
  async restore() {
    const saved=this.pending,id=this.restoreId;
    this.pending=null;
    if (!saved || this.doc().line || this.doc().anchor) {this.restoring=false;return;}
    const view=this.view();
    const {doc}=view.state;
    const h=view.state.field(modelField).headings.find(entry=>entry.id===saved.section);
    const requested=h?doc.lineAt(h.from).number+saved.delta:saved.line;
    const line=doc.line(Math.max(1,Math.min(requested,doc.lines)));
    const reading=this.mode()==='preview';
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    await frame();
    if (id!==this.restoreId) return;
    if (reading) {
      const root=$('reading');
      const element=[...$('preview').querySelectorAll('[data-line]')].findLast(el=>+el.dataset.line<=line.number);
      if (element) root.scrollTop+=element.getBoundingClientRect().top-root.getBoundingClientRect().top-saved.offset;
    } else {
      view.dispatch({selection:{anchor:line.from},effects:EditorView.scrollIntoView(line.from,{y:'start',yMargin:0})});
      await frame();await frame();
      if (id!==this.restoreId) return;
      view.scrollDOM.scrollTop=view.lineBlockAt(line.from).top+view.documentPadding.top-saved.offset;
    }
    this.restoring=false;
  }
  previewIndex() {
    const root=$('reading');
    const top=root.getBoundingClientRect().top;
    const list=this.previewHeaders;
    let lo=0,hi=list.length;
    while(lo<hi) {const mid=(lo+hi)>>1;if(list[mid].getBoundingClientRect().top<top+70)lo=mid+1;else hi=mid;}
    return list.length?Math.max(0,lo-1):-1;
  }
  toggle(h=this.view().state.field(modelField).headings[this.index]) {
    if (!h) return notice('当前文稿没有标题');
    if (this.stars.has(h.id)) this.stars.delete(h.id);
    else this.stars.add(h.id);
    record(this.file,{stars:[...this.stars]});
    $('chapter').classList.toggle('bookmarked',this.stars.has(this.view().state.field(modelField).headings[this.index]?.id));
    return this.stars.has(h.id);
  }
  async pick() {
    const list=this.view().state.field(modelField).headings;
    let selected;
    await dialog('跳转到章节','<input class="look-up" type="search" placeholder="输入标题，或输入 # 和行号"><div class="matches"></div>',{
      noActions:true,wide:true,init:(body,modal)=>{
        const field=body.querySelector('input'),results=body.querySelector('.matches');
        let items=[],index=0;
        const choose=i=>{if (items[i]) {selected=items[i];modal.close();}};
        const update=()=>{
          const term=field.value.trim().toLowerCase();
          const goto=/^#(\d+)$/.exec(term);
          const doc=this.view().state.doc;
          results.replaceChildren();
          if (goto) {
            const line=doc.line(Math.min(doc.lines,Math.max(1,+goto[1])));
            items=[{from:line.from,line:line.number,title:line.text.trim().slice(0,80)||'空行'}];
          } else {
            items=term ? list.filter(h=>h.title.toLowerCase().includes(term)).slice(0,150) :
              list.slice(Math.max(0,this.index-8),Math.max(150,this.index+75));
          }
          index=term?0:Math.max(0,items.indexOf(list[this.index]));
          const frag=document.createDocumentFragment();
          for (const [i,h] of items.entries()) {
            const b=document.createElement('button');
            b.type='button';b.classList.toggle('picked',i===index);
            const title=document.createElement('strong');
            title.textContent=(this.stars.has(h.id)?'★  ':'')+h.title;
            const note=document.createElement('span');
            note.textContent=(h.parent>=0?list[h.parent].title+'   ·   ':'')+'第 '+doc.lineAt(h.from).number+' 行';
            b.append(title,note);
            b.onclick=()=>choose(i);frag.append(b);
          }
          results.append(frag);
          if (!items.length) results.textContent=list.length?'未找到匹配的章节':'文稿没有标题，输入 # 和行号即可跳转';
          results.children[index]?.scrollIntoView({block:'nearest'});
        };
        field.oninput=update;field.onkeydown=e=>{
          if (e.isComposing) return;
          if(e.key==='Enter'){e.preventDefault();choose(index);return;}
          if (!['ArrowUp','ArrowDown'].includes(e.key)||!items.length) return;
          e.preventDefault();
          results.children[index].classList.remove('picked');
          index=(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
          results.children[index].classList.add('picked');
          results.children[index].scrollIntoView({block:'nearest'});
        };
        update();
      }
    });
    if (selected) this.jump(selected);
  }
}
