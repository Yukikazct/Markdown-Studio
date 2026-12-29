import TurndownService from 'turndown';
import {gfm} from 'turndown-plugin-gfm';
import DOMPurify from 'dompurify';
import {renderMarkdown,localImagePrefix} from './render.mjs';

const converter=new TurndownService({headingStyle:'atx',bulletListMarker:'-',codeBlockStyle:'fenced',emDelimiter:'*'});
converter.use(gfm);
converter.addRule('equation',{
  filter:node=>node.nodeName==='SPAN' && node.hasAttribute('data-formula'),
  replacement:(_content,node)=>node.textContent
});
export function pastedMarkdown(html) {
  return converter.turndown(DOMPurify.sanitize(html,{
    USE_PROFILES:{html:true},FORBID_TAGS:['script','style','form'],ALLOW_DATA_ATTR:false
  }));
}

const asElement=node=>node.nodeType===Node.ELEMENT_NODE?node:node.parentElement;
function fragment(range,root) {
  // A formula is atomic. Never read the TeX of an equation cut by a boundary.
  for (const node of [range.startContainer,range.endContainer]) {
    const tex=asElement(node).closest('.tex[data-tex]');
    if (!tex) continue;
    const whole=document.createRange();
    whole.selectNodeContents(tex);
    if (range.compareBoundaryPoints(Range.START_TO_START,whole)>0 ||
        range.compareBoundaryPoints(Range.END_TO_END,whole)<0) return null;
  }
  const wrapper=document.createElement('div');
  let content=range.cloneContents();
  // cloneContents omits the common inline ancestor on a partial selection.
  for (let el=asElement(range.commonAncestorContainer);el && el!==root;el=el.parentElement) {
    if (!el.matches('a,strong,b,em,i,u,s,del,ins,sub,sup,mark,code,pre,span,p,h1,h2,h3,h4,h5,h6')) break;
    const clone=el.cloneNode(false);
    clone.append(content);
    content=clone;
  }
  wrapper.append(content);
  return wrapper;
}
function clean(root) {
  root.querySelectorAll('[hidden],script,style,button,.lang-label,.eq-number,svg:not(.tex svg)').forEach(el=>el.remove());
  for (const detail of root.querySelectorAll('details:not([open])')) {
    const summary=detail.querySelector(':scope > summary');
    if(summary)detail.replaceWith(summary);else detail.remove();
  }
  for (const node of root.querySelectorAll('.tex[data-tex]')) {
    const display=node.classList.contains('tex-block');
    const span=document.createElement('span');
    span.dataset.formula='';
    span.textContent=display?'$$\n'+node.dataset.tex+'\n$$':'$'+node.dataset.tex+'$';
    node.replaceWith(span);
  }
  for (const img of root.querySelectorAll('img[src]')) {
    if (!img.src.startsWith(localImagePrefix)) continue;
    const path=new URL(img.src).searchParams.get('path');
    if(path) img.setAttribute('src',path);
  }
  return DOMPurify.sanitize(root.innerHTML,{
    ALLOWED_TAGS:['p','br','div','span','a','h1','h2','h3','h4','h5','h6','blockquote','pre','code',
      'strong','em','b','i','del','s','u','mark','sub','sup','ins','ul','ol','li','hr','img',
      'table','thead','tbody','tr','th','td','dl','dt','dd','input'],
    ALLOWED_ATTR:['href','src','alt','align','checked','disabled','type','start','data-formula'],
    ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false
  });
}
function htmlFor(text) {
  const root=document.createElement('template');
  root.innerHTML=renderMarkdown(text);
  const content=document.createElement('div');
  content.append(root.content);
  return clean(content).replaceAll(' data-formula=""','');
}

// Return exactly one source of truth. A stale CodeMirror selection must never
// be substituted for a collapsed preview range or a selection in a utility field.
export function selectionForCopy({view,mode,preview}) {
  const active=document.activeElement;
  if (active?.matches('input,textarea,select')) {
    if (mode!=='writing'||!active.matches('input.cell-editor')||!view.dom.contains(active)) return null;
    const from=active.selectionStart,to=active.selectionEnd;
    return to>from?{kind:'cell',text:active.value.slice(from,to)}:null;
  }
  const selection=window.getSelection();
  if (!selection || selection.rangeCount!==1 || selection.isCollapsed) return null;
  const range=selection.getRangeAt(0);
  if ((mode==='preview'||mode==='split') && preview.contains(range.commonAncestorContainer)) {
    const selected=fragment(range,preview);
    return selected?{kind:'preview',html:clean(selected)}:null;
  }
  if (mode==='preview' || !view.hasFocus || !view.contentDOM.contains(range.commonAncestorContainer)) return null;
  const {main,ranges}=view.state.selection;
  if (main.empty || ranges.length!==1) return null;
  // A menu click can race selectionchange. Refuse a mismatched DOM/editor pair
  // to avoid using a stale range, especially inside a live widget.
  try {
    if (view.posAtDOM(range.startContainer,range.startOffset)!==main.from ||
        view.posAtDOM(range.endContainer,range.endOffset)!==main.to) return null;
  } catch {return null;}
  return {kind:'editor',text:view.state.sliceDoc(main.from,main.to)};
}
export function copyValue({view,mode,preview,snapshot},all,html) {
  const value=all?{kind:'document',text:snapshot()}:selectionForCopy({view,mode,preview});
  if (!value) return null;
  if (value.kind==='preview') {
    const markdown=converter.turndown(value.html);
    if (!markdown.trim()) return null;
    return html?value.html.replaceAll(' data-formula=""',''):markdown;
  }
  return html?htmlFor(value.text):value.text;
}
