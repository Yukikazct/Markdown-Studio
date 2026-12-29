import {renderMarkdown,enhance} from './render.mjs';
import {headingType,contentsHtml} from './model.mjs';
import {headingBefore} from './position.mjs';
import {modelField} from './live.mjs';

// Only independent top-level prose/heading blocks may be parsed out of context.
// Anything that may define or consume a reference needs whole-document parsing.
const contextual=raw=>/[[\]<>]|\\(?:eqref|ref|tag|label)\b|^\s*(?:\$\$|\\\[|:{1,3} |[|])/m.test(raw);
function isolatedBlock(state,from,to) {
  const {doc}=state,model=state.field(modelField);
  const first=doc.lineAt(from);
  const block=model.tree.topNode.childAfter(first.from);
  if (!block || block.from>from || block.to<to || block.to-block.from>65536) return;
  const heading=headingType.test(block.name);
  if (!heading && block.name!=='Paragraph')return;
  const start=doc.lineAt(block.from),end=doc.lineAt(block.to);
  const raw=doc.sliceString(start.from,end.to);
  if (contextual(raw))return;
  return {line:start.number,end:end.number,name:block.name,heading};
}
function changesFor(update) {
  if (update.startState.doc.lines!==update.state.doc.lines)return null;
  const dirty=[];
  let unsafe=false;
  update.changes.iterChangedRanges((fromA,toA,fromB,toB)=>{
    if(unsafe)return;
    const old=isolatedBlock(update.startState,fromA,toA),next=isolatedBlock(update.state,fromB,toB);
    if (!old || !next || old.line!==next.line || old.end!==next.end || old.name!==next.name)unsafe=true;
    else dirty.push(next);
  });
  return unsafe?null:dirty;
}
const dependent=text=>/\[\^|\$\$|\\(?:eqref|ref|tag|label)\b|^\s*\[[^\]]+\]:/m.test(text);
function affectsReferences(update) {
  let changed=false;
  update.changes.iterChangedRanges((a,b,c,d)=>{
    const old=update.startState.doc,next=update.state.doc;
    if (dependent(old.sliceString(old.lineAt(a).from,old.lineAt(b).to)) ||
        dependent(next.sliceString(next.lineAt(c).from,next.lineAt(d).to)))changed=true;
  });
  return changed;
}
// A paragraph split/join or a new heading can change line counts without
// changing the interpretation of any block beyond adjacent blank lines.
function region(state,start,last) {
  const {doc}=state,model=state.field(modelField);
  const from=doc.line(start).from,to=doc.line(last).to;
  if (to-from>65536)return;
  const text=doc.sliceString(from,to);
  if(contextual(text))return;
  const blocks=[],headings=[];
  for(let node=model.tree.topNode.childAfter(from);node && node.from<=to;node=node.nextSibling) {
    const heading=/^ATXHeading/.test(node.name);
    if(node.from<from || node.to>to || (!heading && node.name!=='Paragraph'))return;
    const tag=heading?'H'+node.name.at(-1):'P';
    if (heading)headings.push(model.headings[headingBefore(model.headings,node.from)]);
    blocks.push({line:doc.lineAt(node.from).number,end:doc.lineAt(node.to).number,tag});
  }
  return {text,blocks,headings};
}
function changedRegion(previous,state,changes) {
  if(!previous || !changes)return;
  const old=previous.doc,next=state.doc;
  let start=Infinity,a,b;
  changes.iterChangedRanges((from,to,_fromB,toB)=>{
    start=Math.min(start,old.lineAt(from).number);
    a=old.lineAt(to).number;b=next.lineAt(toB).number;
  });
  if(!a || a-start>32 || b-start>32)return;
  while(start>1 && old.line(start-1).text.trim()) {
    start--;
    if (a-start>32)return;
  }
  while(a<old.lines && old.line(a+1).text.trim()) {
    a++;b++;
    if (a-start>32)return;
  }
  if (b>next.lines || b-a!==next.lines-old.lines)return;
  const left=region(previous,start,a),right=region(state,start,b);
  if(left?.blocks.length && right?.blocks.length)return {left,right,start,last:a,delta:b-a};
}
export class PreviewUpdates {
  constructor({root,reading,position,view,active,complete,report}) {
    Object.assign(this,{root,reading,position,view,active,complete,report});
    this.dirty=new Map();
    this.original=new WeakMap();
    this.epoch=0;
  }
  reset(clear=false) {
    clearTimeout(this.timer);
    this.dirty.clear();
    this.previous=this.changes=null;
    this.whole=this.references=false;
    this.epoch++;
    if(clear){this.root.replaceChildren();this.position.index.clear();}
  }
  edit(update) {
    if(!this.active())return;
    this.previous ||= update.startState;
    this.changes=this.changes?this.changes.compose(update.changes):update.changes;
    const blocks=!this.whole && changesFor(update);
    if (blocks) {
      for (const block of blocks)this.dirty.set(block.line,block);
    } else {
      this.whole=true;
      this.references ||= affectsReferences(update);
    }
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.paint(true).catch(this.report),60);
  }
  async paint(edit=false) {
    if(!this.active())return;
    const {state}=this.view(),model=state.field(modelField);
    const targets=edit && !this.references && (this.whole?this.splice(state,model):
      this.dirty.size<=32 && this.patch(state,model));
    const reuse=edit && this.references;
    const top=this.reading.scrollTop;
    const anchor=edit && !targets?this.position.capture():null;
    this.reset();
    const epoch=this.epoch;
    let roots=targets;
    if (!targets) {
      const html=renderMarkdown(state.doc.toString(),model);
      if(reuse)roots=this.reconcile(html);
      else {this.root.innerHTML=html;roots=[this.root];}
      this.position.index.rebuild(this.root);
      this.reading.scrollTop=top;
      if (anchor) this.position.restore(anchor,'reader');
    }
    // Keep the pre-enhancement representation for dependency updates. Ordinary
    // prose needs no snapshot and does not traverse the rest of the document.
    for(const node of roots) {
      const enriched=node.querySelectorAll('.tex[data-tex],.diagram');
      for(let child of enriched) {
        while(child.parentElement && child.parentElement!==this.root)child=child.parentElement;
        if (!this.original.has(child))this.original.set(child,child.outerHTML);
      }
    }
    await Promise.all(roots.map(node=>enhance(node,child=>this.root.contains(child))));
    if (this.epoch===epoch && this.active()) {
      this.position.reflow();
      this.complete();
    }
  }
  patch(state,model) {
    if(!this.dirty.size)return null;
    const {doc}=state,index=this.position.index;
    const pairs=[];
    let toc=false;
    for (const {line,end,heading} of this.dirty.values()) {
      const item=index.byLine.get(line);
      if (!item || item.end!==end || item.node.parentElement!==this.root)return null;
      if (heading?!/^H[1-6]$/.test(item.node.tagName):item.node.tagName!=='P')return null;
      const start=doc.line(line).from;
      const text=doc.sliceString(start,doc.line(end).to);
      const entry=heading && model.headings[headingBefore(model.headings,start+3)];
      if(heading && !entry)return null;
      const template=document.createElement('template');
      template.innerHTML=renderMarkdown(text,{headings:entry?[entry]:[],equations:[],labels:model.labels});
      const next=template.content.firstElementChild;
      if (template.content.childElementCount!==1 || next.tagName!==item.node.tagName ||
          +next.dataset.endLine!==end-line+1)return null;
      next.dataset.line=String(line);next.dataset.endLine=String(end);
      pairs.push({item,next});
      toc ||= heading;
    }
    for(const {item,next} of pairs) {
      item.node.replaceWith(next);item.node=next;
    }
    if(toc)this.refreshHeadings(model.headings);
    return pairs.map(pair=>pair.next);
  }
  splice(state,model) {
    const section=changedRegion(this.previous,state,this.changes);
    if(!section)return null;
    const {left,right,start,last,delta}=section;
    const old=left.blocks.map(block=>this.position.index.byLine.get(block.line));
    for(const [i,item] of old.entries()){
      const block=left.blocks[i];
      if(!item || item.end!==block.end || item.node.tagName!==block.tag ||
          item.node.parentElement!==this.root || (i && old[i-1].node.nextElementSibling!==item.node))return null;
    }
    const template=document.createElement('template');
    template.innerHTML=renderMarkdown(right.text,{headings:right.headings,equations:[],labels:model.labels}).trimEnd();
    const next=[...template.content.children];
    if (next.length!==right.blocks.length)return null;
    for (const [i,node] of next.entries()){
      const block=right.blocks[i];
      if (node.tagName!==block.tag || +node.dataset.line+start-1!==block.line ||
          +node.dataset.endLine+start-1!==block.end)return null;
      node.dataset.line=String(block.line);node.dataset.endLine=String(block.end);
    }
    if(delta)for(const node of this.root.querySelectorAll('[data-line]')){
      const line=+node.dataset.line;
      if(line<=last)continue;
      node.dataset.line=String(line+delta);
      if(node.dataset.endLine)node.dataset.endLine=String(+node.dataset.endLine+delta);
    }
    const range=document.createRange();
    range.setStartBefore(old[0].node);range.setEndAfter(old.at(-1).node);
    range.deleteContents();range.insertNode(template.content);
    if(left.headings.length || right.headings.length)this.refreshHeadings(model.headings,true);
    this.position.index.rebuild(this.root);
    if (this.view().hasFocus) this.position.restore(this.position.capture(false),'reader');
    return next;
  }
  refreshHeadings(headings,structural=false) {
    // A rename can affect duplicate slugs farther down the file.
    const list=this.root.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]');
    for(const [i,h] of headings.entries()) {
      if(list[i] && list[i].id!==h.id)list[i].id=h.id;
    }
    for(const toc of this.root.querySelectorAll('nav.toc[data-line]')) {
      if (structural) {
        const template=document.createElement('template');
        template.innerHTML=contentsHtml(headings);
        toc.replaceChildren(...template.content.firstElementChild.childNodes);
        continue;
      }
      const links=toc.querySelectorAll('a');
      for(const [i,h] of headings.entries()){
        const link=links[i];
        if(!link)continue;
        if(link.textContent!==h.title)link.textContent=h.title;
        if(link.getAttribute('href')!=='#'+h.id)link.setAttribute('href','#'+h.id);
      }
    }
  }
  // Footnotes and equation labels can change text in distant paragraphs.
  // Parse in global context, but replace only nodes whose rendered output differs.
  reconcile(html) {
    const template=document.createElement('template');
    template.innerHTML=html;
    const old=[...this.root.childNodes],next=[...template.content.childNodes];
    if (old.length!==next.length) {
      this.root.replaceChildren(template.content);
      return [this.root];
    }
    const updated=[];
    for(let i=0;i<old.length;i++) {
      const a=old[i],b=next[i];
      if (this.original.has(a)?this.original.get(a)===b.outerHTML:a.isEqualNode(b))continue;
      a.replaceWith(b);
      if(b.nodeType===Node.ELEMENT_NODE)updated.push(b);
    }
    return updated;
  }
}
