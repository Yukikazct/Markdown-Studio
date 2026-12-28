import {$} from './ui.mjs';
import {button} from './icons.mjs';

let panel,field,counter,hits=[],which=0,caseSensitive=false,timeout;
function open() {
  if (panel) return;
  panel=document.createElement('div');
  panel.id='readerFind';panel.className='finder';
  const body=document.createElement('div');panel.append(body);
  field=document.createElement('input');
  field.type='search';field.placeholder='在阅读页查找';field.ariaLabel='在阅读页查找';
  counter=document.createElement('small');
  const toggle=button('CaseSensitive','区分大小写',()=>{
    caseSensitive=!caseSensitive;toggle.classList.toggle('selected',caseSensitive);refresh(true);
  });
  toggle.classList.toggle('selected',caseSensitive);
  const prev=button('ChevronUp','上一个',()=>move(-1));
  const next=button('ChevronDown','下一个',()=>move(1));
  body.append(field,counter,toggle,prev,next,button('X','关闭',close));
  $('paper').insertBefore(panel,$('work'));
  field.oninput=()=>{clearTimeout(timeout);hits=[];timeout=setTimeout(()=>refresh(true),85);};
  field.onkeydown=e=>{
    if (e.isComposing) return;
    if (e.key==='Escape') {e.preventDefault();close();}
    if (e.key==='Enter') {e.preventDefault();clearTimeout(timeout);if (!hits.length) refresh(true); else move(e.shiftKey?-1:1);}
  };
}
function paint(scroll) {
  if (!panel) return;
  const active=hits[which];
  CSS.highlights.delete('studio-current');
  if (active) {
    CSS.highlights.set('studio-current',new Highlight(active));
    if (scroll) {
      const rect=active.getBoundingClientRect(),reader=$('reading');
      reader.scrollTop+=rect.top-reader.getBoundingClientRect().top-reader.clientHeight*.35;
    }
  }
  counter.textContent=!field.value?'':hits.length?(which+1)+' / '+hits.length+(hits.length>=20000?'+':''):'无结果';
}
function refresh(scroll=false) {
  if (!panel) return;
  const root=$('preview');
  const needle=field.value;
  hits=[];
  if (needle) {
    // Search rendered phrases across inline styles, keeping paragraph and cell boundaries.
    const matcher=new RegExp(RegExp.escape(needle),caseSensitive?'gu':'giu');
    let pieces=[],content='';
    function flush() {
      if (!content) return;
      matcher.lastIndex=0;
      let hit,first=0;
      while (hits.length<20000 && (hit=matcher.exec(content))) {
        const start=hit.index,end=start+hit[0].length;
        while (first+1<pieces.length && pieces[first+1].start<=start) first++;
        let last=first;
        while (last+1<pieces.length && pieces[last+1].start<end) last++;
        const range=new Range();
        range.setStart(pieces[first].node,start-pieces[first].start);
        range.setEnd(pieces[last].node,end-pieces[last].start);
        hits.push(range);
      }
      pieces=[];content='';
    }
    function visit(node) {
      if (hits.length>=20000) return;
      if (node.nodeType===Node.TEXT_NODE) {
        if (node.length) {pieces.push({node,start:content.length});content+=node.data;}
        return;
      }
      if (node.nodeType!==Node.ELEMENT_NODE) return;
      if (node.matches('.tex,svg,style,script,.lang-label,[hidden],br,img,hr')) {flush();return;}
      const block=node.matches('p,div,h1,h2,h3,h4,h5,h6,pre,li,blockquote,td,th,dd,dt,section,nav,.toc a');
      if (block) flush();
      for (let el=node.firstChild;el;el=el.nextSibling) visit(el);
      if (block) flush();
    }
    visit(root);flush();
  }
  CSS.highlights.set('studio-matches',new Highlight(...hits));
  which=scroll?0:Math.max(0,Math.min(hits.length-1,which));
  paint(scroll);
}
function show() {
  const sel=window.getSelection();
  const value=sel && !sel.isCollapsed && $('preview').contains(sel.anchorNode) ? sel.toString():'';
  open();
  if (value && value.length<200) field.value=value;
  field.focus();field.select();
  refresh();
}
function move(dir) {
  if (!panel) return show();
  if (!hits.length) return;
  which=(which+dir+hits.length)%hits.length;paint(true);
}
function close() {
  clearTimeout(timeout);
  panel?.remove();panel=null;hits=[];
  CSS.highlights.delete('studio-matches');
  CSS.highlights.delete('studio-current');
}
export const readerFind={show,close,move,refresh};
