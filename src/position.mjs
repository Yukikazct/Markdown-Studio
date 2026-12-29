// Document coordinates are 1-based source lines, plus a fraction of a wrapped
// line and its screen offset. Section/delta survive edits above a saved place.
const probe=64;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
function before(list,accept) {
  let lo=0,hi=list.length;
  while(lo<hi) {const mid=(lo+hi)>>1;if(accept(list[mid]))lo=mid+1;else hi=mid;}
  return list.length?Math.max(0,lo-1):-1;
}
export const headingBefore=(list,pos)=>before(list,h=>h.from<=pos);
export function resolveLine(doc,headings,anchor) {
  const section=anchor.section && headings.find(h=>h.id===anchor.section);
  const number=section?doc.lineAt(section.from).number+(anchor.delta||0):anchor.line;
  return clamp(Math.trunc(number)||1,1,doc.lines);
}

// Keep a source-ordered index. Duplicate mappings (e.g. table > thead > tr)
// prefer the smallest visible source block. Relocated footnotes are not in order.
export class PreviewIndex {
  constructor(){this.clear();}
  clear(){this.items=[];this.byLine=new Map();}
  rebuild(root) {
    this.clear();
    for(const node of root.querySelectorAll('[data-line]')) {
      const line=+node.dataset.line,end=+node.dataset.endLine||line;
      if (!Number.isSafeInteger(line)||line<1||node.closest('.footnotes')) continue;
      const last=this.items.at(-1);
      if (last && last.line>line)continue;
      if (last?.line===line) {
        if (node.tagName==='IMG'||last.end<end)continue;
        this.items.pop();
      }
      const entry={node,line,end};
      this.items.push(entry);this.byLine.set(line,entry);
    }
  }
  atLine(line){return this.byLine.get(line)||this.items[before(this.items,b=>b.line<=line)];}
  atHeight(y){return this.items[before(this.items,b=>b.node.getBoundingClientRect().top<=y)];}
}
function coordinates(first,last,top,height) {
  const fraction=top<0?clamp((probe-top)/Math.max(1,height),0,.999999):0;
  const source=first+fraction*(last-first+1);
  const line=Math.floor(source);
  return {line,fraction:source-line,offset:top+fraction*height};
}
function screenOffset(anchor,first,last,height) {
  const ratio=clamp((anchor.line-first+(anchor.fraction||0))/(last-first+1),0,.999999);
  return (anchor.offset??35)-ratio*height;
}

export class DocumentPosition {
  constructor({view,model,mode,reading,preview,changed}) {
    Object.assign(this,{view,model,mode,reading,preview,changed});
    this.index=new PreviewIndex();
    this.expected=new WeakMap();
    this.resize=new ResizeObserver(()=>this.reflow());
    this.interrupt=()=>this.cancel();
    for (const event of ['wheel','touchstart','pointerdown','keydown'])
      document.addEventListener(event,this.interrupt,{capture:true,passive:true});
    document.addEventListener('load',e=>{
      if (e.target instanceof HTMLImageElement) this.reflow();
    },true);
    document.fonts?.addEventListener('loadingdone',()=>this.reflow());
  }
  attach() {
    this.cancel();
    this.index.clear();
    this.resize.disconnect();
    this.resize.observe(this.preview);
    this.resize.observe(this.view().contentDOM);
  }
  cancel() {
    this.pin=null;
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.syncFrame);
    this.frame=this.syncFrame=0;
    this.expected=new WeakMap();
  }
  describe(point) {
    const {doc}=this.view().state;
    const line=clamp(point.line,1,doc.lines);
    const list=this.model().headings,section=list[headingBefore(list,doc.line(line).from)];
    return {...point,line,section:section?.id,delta:section?line-doc.lineAt(section.from).number:0};
  }
  capture(reader=this.mode()==='preview') {
    const v=this.view(),{doc}=v.state;
    const el=reader?this.reading:v.scrollDOM;
    if (el.scrollTop<2) return this.describe({line:1,offset:0,fraction:0,edge:'start'});
    const edge=el.scrollTop+el.clientHeight>=el.scrollHeight-2?'end':undefined;
    let point;
    if (reader) {
      const origin=el.getBoundingClientRect().top;
      const item=this.index.atHeight(origin+probe);
      if(!item)return {line:1,edge:'start'};
      const rect=item.node.getBoundingClientRect();
      point=coordinates(item.line,item.end,rect.top-origin,rect.height);
    } else {
      const origin=v.scrollDOM.scrollTop-v.documentPadding.top;
      let block=v.lineBlockAtHeight(Math.max(0,origin+probe));
      let line=doc.lineAt(block.from);
      // Whitespace lines have no corresponding preview node. Use the closest
      // visible text, preferring the preceding line when it is still on screen.
      if (!line.text.trim() && block.from===block.to) {
        const prev=line.number>1 && v.lineBlockAt(doc.line(line.number-1).from);
        const next=line.number<doc.lines && v.lineBlockAt(doc.line(line.number+1).from);
        block=prev && prev.bottom>origin?prev:next||prev||block;
        line=doc.lineAt(block.from);
      }
      point=coordinates(line.number,doc.lineAt(block.to).number,block.top-origin,block.height);
    }
    return this.describe({...point,edge});
  }
  currentIndex(reader=this.mode()==='preview') {
    const {doc}=this.view().state;
    return headingBefore(this.model().headings,doc.line(this.capture(reader).line).from);
  }
  apply(anchor,reader) {
    const v=this.view(),el=reader?this.reading:v.scrollDOM;
    let top;
    if (anchor.edge==='start')top=0;
    else if (anchor.edge==='end')top=el.scrollHeight-el.clientHeight;
    else if(reader) {
      const item=this.index.atLine(anchor.line);
      if (!item || !item.node.isConnected)return;
      const rect=item.node.getBoundingClientRect();
      top=el.scrollTop+rect.top-el.getBoundingClientRect().top-screenOffset(anchor,item.line,item.end,rect.height);
    } else {
      const {doc}=v.state;
      const block=v.lineBlockAt(doc.line(clamp(anchor.line,1,doc.lines)).from);
      top=block.top+v.documentPadding.top-screenOffset(anchor,doc.lineAt(block.from).number,doc.lineAt(block.to).number,block.height);
    }
    if (Math.abs(el.scrollTop-top)>.6) el.scrollTop=top;
    this.expected.set(el,el.scrollTop);
  }
  // Keep a temporary anchor while CodeMirror measures and images/graphs settle.
  // Any manual scroll or edit releases it. Never feed our own scroll back.
  restore(anchor,target='both') {
    this.cancel();
    if (!anchor)return;
    const line=resolveLine(this.view().state.doc,this.model().headings,anchor);
    this.pin={anchor:{...anchor,line},target,passes:3};
    this.reflow();
  }
  reflow() {
    if(!this.pin || this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;
      const pin=this.pin;
      if(!pin)return;
      const mode=this.mode();
      if (pin.target!=='reader' && mode!=='preview')this.apply(pin.anchor,false);
      if (pin.target!=='editor' && (mode==='preview'||mode==='split'))this.apply(pin.anchor,true);
      if (--pin.passes>0)this.reflow();
      else this.changed();
    });
  }
  scrolled(fromEditor) {
    const el=fromEditor?this.view().scrollDOM:this.reading;
    if (Math.abs((this.expected.get(el)??-10)-el.scrollTop)<1)return;
    const target=fromEditor?'editor':'reader';
    if (this.pin?.passes>0 && (this.pin.target==='both'||this.pin.target===target))return;
    this.cancel();
    if (this.mode()!=='split')return;
    this.syncFrame=requestAnimationFrame(()=>{
      this.syncFrame=0;
      if(this.mode()==='split') this.restore(this.capture(!fromEditor),fromEditor?'reader':'editor');
    });
  }
}
