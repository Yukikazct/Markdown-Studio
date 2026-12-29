import {renderMarkdown,enhance} from './render.mjs';
import {headingType} from './model.mjs';
import {headingBefore} from './position.mjs';
import {modelField} from './live.mjs';

// Only independent top-level prose/heading blocks may be parsed out of context.
// Anything that may define or consume a reference needs whole-document parsing.
function isolatedBlock(state,from,to) {
  const {doc}=state,model=state.field(modelField);
  const first=doc.lineAt(from);
  const block=model.tree.topNode.childAfter(first.from);
  if (!block || block.from>from || block.to<to || block.to-block.from>65536) return;
  const heading=headingType.test(block.name);
  if (!heading && block.name!=='Paragraph')return;
  const start=doc.lineAt(block.from),end=doc.lineAt(block.to);
  const raw=doc.sliceString(start.from,end.to);
  if (/[[\]<>]|\\(?:eqref|ref|tag|label)\b|^\s*(?:\$\$|\\\[|:{1,3} |[|])/m.test(raw))return;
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
    this.whole=this.references=false;
    this.epoch++;
    if(clear){this.root.replaceChildren();this.position.index.clear();}
  }
  edit(update) {
    if(!this.active())return;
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
    const targets=edit && !this.whole && this.dirty.size<=32 && this.patch(state,model);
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
  refreshHeadings(headings) {
    // A rename can affect duplicate slugs farther down the file.
    const list=this.root.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]');
    for(const [i,h] of headings.entries()) {
      if(list[i] && list[i].id!==h.id)list[i].id=h.id;
    }
    for(const toc of this.root.querySelectorAll('nav.toc[data-line]')) {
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
