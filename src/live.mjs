import {referenceAt,resolveReferences} from './equations.mjs';
import {StateField, StateEffect, Facet, EditorSelection} from '@codemirror/state';
import {EditorView, ViewPlugin, WidgetType, Decoration} from '@codemirror/view';
import {analyze,contentsHtml,headingType,inlineFormula,blockTeX,specialBlocks,escapeHtml as esc} from './model.mjs';
import {emojiText, codeHtml, equationHTML, sanitize, enhance, imageInfo, imageUrl} from './render.mjs';
import {mountTable} from './table.mjs';
import {button} from './icons.mjs';

export const actions=Facet.define({combine:values=>values[0]});
export const modelField=StateField.define({
  create:s=>analyze(s.doc.toString()),
  update:(value,tr)=>tr.docChanged?analyze(tr.newDoc.toString(),value,tr.changes):value
});
export const explicitEdit=StateEffect.define();
const editField=StateField.define({
  create:()=>null,
  update(value,tr) {
    for (const effect of tr.effects) if (effect.is(explicitEdit)) return effect.value;
    if (tr.docChanged || tr.selection) return null;
    return value;
  }
});
const activeWithin=(selection,from,to)=>selection.empty ? selection.head>from && selection.head<to :
  selection.from<to && selection.to>from && (selection.from>from || selection.to<to);
const lineClass=(classes,attrs)=>Decoration.line({class:classes,attributes:attrs});
const markClass=(classes,attrs)=>Decoration.mark({class:classes,attributes:attrs});

export function replaceRange(view,from,to,insert,cursor=from+insert.length,extra={}) {
  view.dispatch({changes:{from,to,insert},selection:{anchor:cursor},scrollIntoView:true,userEvent:'input',...extra});
  view.focus();
}
export function activate(view,pos,explicit=null) {
  view.dispatch({selection:EditorSelection.cursor(Math.max(0,Math.min(view.state.doc.length,pos))),
    effects:explicitEdit.of(explicit),scrollIntoView:true});
  view.focus();
}

class Block extends WidgetType {
  constructor(name,from,raw,contents='') {super();Object.assign(this,{name,from,raw,contents});}
  eq(other) {return this.name===other.name && this.raw===other.raw && this.from===other.from && this.contents===other.contents;}
  get estimatedHeight() {
    switch (this.name) {
      case 'HorizontalRule':return 25;
      case 'ContentsBlock':return 96;
      case 'FormulaBlock':return 62;
      case 'Table':case 'SimpleTable':return 36*Math.max(1,this.raw.split('\n').length-1);
      default:return Math.max(60,22*(this.raw.split('\n').length-1));
    }
  }
  toDOM(view) {
    const {name,from,raw}=this;
    const handlers=view.state.facet(actions);
    const el=document.createElement('div');
    el.className='live-block '+name;
    el.dataset.block=String(from);
    const edit=(at=1)=>activate(view,from+Math.min(at,Math.max(1,raw.length-1)),from);
    let offset=1;
    if (name==='Table'||name==='SimpleTable') {
      mountTable(el,raw,from,view,handlers);
      return el;
    }
    if (name==='ContentsBlock') el.innerHTML=this.contents;
    if (name==='HorizontalRule') el.innerHTML='<hr>';
    if (name==='FormulaBlock') {
      const tex=blockTeX(raw);
      el.innerHTML=this.contents || '<pre>'+esc(raw)+'</pre>';
      offset=Math.max(2,raw.indexOf(tex));
      const copy=button('ClipboardCopy','复制 LaTeX',e=>{e.stopPropagation();handlers.copy(tex||raw);});
      copy.className='copy-code';el.append(copy);
    }
    if (name==='FencedCode'||name==='CodeBlock') {
      const lines=raw.split('\n');
      let language='';
      if (name==='FencedCode') {
        const first=lines.shift();
        offset=first.length+1;
        language=first.replace(/^\s*(`{3,}|~{3,})/,'').trim().split(/\s/)[0];
        if (/^\s*(`{3,}|~{3,})\s*$/.test(lines.at(-1))) lines.pop();
      }
      const inner=lines.join('\n');
      el.innerHTML=codeHtml(inner,language);
      const copy=button('ClipboardCopy','复制代码',e=>{e.stopPropagation();handlers.copy(inner);});
      copy.className='copy-code';
      el.append(copy);
    }
    if (name==='HTMLBlock') el.innerHTML=sanitize(raw) || '<pre>'+esc(raw)+'</pre>';
    if (name==='FrontMatter') el.innerHTML='<pre class="metadata">'+esc(raw)+'</pre>';
    el.addEventListener('mousedown',event=>{
      if (!event.target.closest('a,button,summary,input')) event.stopPropagation();
    });
    el.addEventListener('click',event=>{
      if (event.target.closest('a,button,summary,input') || !window.getSelection()?.isCollapsed) return;
      event.preventDefault();
      if (event.target.closest('code')) {
        const range=document.caretRangeFromPoint(event.clientX,event.clientY);
        const code=event.target.closest('code');
        if (range && code.contains(range.startContainer)) {
          const r=document.createRange();r.selectNodeContents(code);r.setEnd(range.startContainer,range.startOffset);
          edit(offset+r.toString().length);return;
        }
      }
      edit(offset);
    });
    const pen=button('PenLine','编辑原文',()=>edit(offset),14);
    pen.className='edit-block';
    el.append(pen);
    enhance(el).then(()=>{if(el.isConnected) view.requestMeasure();});
    return el;
  }
}
class FormulaPreview extends WidgetType {
  constructor(tex){super();this.tex=tex;}
  eq(b){return b.tex===this.tex;}
  toDOM(view){
    const div=document.createElement('div');
    div.className='math-edit-preview';
    div.innerHTML='<span class="tex tex-block" data-tex="'+esc(this.tex)+'"></span>';
    enhance(div).then(()=>{if(div.isConnected)view.requestMeasure();});
    return div;
  }
}
function currentBlock(state) {
  const {head}=state.selection.main, blocks=state.field(modelField).blocks;
  const explicit=state.field(editField);
  let low=0,high=blocks.length-1;
  while (low<=high) {
    const mid=(low+high)>>1,entry=blocks[mid];
    if (head<entry.from) high=mid-1;
    else if (head>entry.to) low=mid+1;
    else return (head>entry.from && head<entry.to || explicit===entry.from)?entry:null;
  }
  return null;
}
function blockDecorations(state,active) {
  const model=state.field(modelField),ranges=[];
  let toc;
  for (const item of model.blocks) {
    const {from,to,name}=item;
    if (to<=from) continue;
    const raw=state.sliceDoc(from,to);
    // A half-typed fence must stay editable until the closing line exists.
    const opening=name==='FencedCode' && /^(`{3,}|~{3,})/.exec(raw)?.[1];
    const incomplete=(opening && (!raw.includes('\n') || !raw.slice(raw.lastIndexOf('\n')+1).trim().startsWith(opening))) ||
      (name==='FormulaBlock' && blockTeX(raw)===null);
    if (active===item || incomplete) {
      const start=state.doc.lineAt(from).number, end=state.doc.lineAt(to).number;
      for (let i=start;i<=end;i++) {
        const l=state.doc.line(i);
        ranges.push(lineClass('raw-block'+(i===start?' raw-start':'')+(i===end?' raw-end':'')+
          (name==='FencedCode' && (i===start||i===end)?' raw-fence':'')).range(l.from));
      }
      if (name==='FormulaBlock') {
        const tex=blockTeX(raw);
        if (tex) ranges.push(Decoration.widget({block:true,side:1,widget:new FormulaPreview(resolveReferences(item.equation?.value||tex,model.labels))}).range(to));
      }
      continue;
    }
    if (name==='ContentsBlock' && !toc) toc=contentsHtml(model.headings);
    const contents=name==='ContentsBlock'?toc:item.equation?equationHTML(item.equation,model.labels):'';
    const widget=new Block(name,from,raw,contents);
    ranges.push(Decoration.replace({widget,block:true,inclusive:false}).range(from,to));
  }
  return {decorations:Decoration.set(ranges,true),active};
}
const blockField=StateField.define({
  create:s=>blockDecorations(s,currentBlock(s)),
  update(val,tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.some(e=>e.is(explicitEdit))) return val;
    const active=currentBlock(tr.state);
    if (!tr.docChanged && active===val.active) return val;
    return blockDecorations(tr.state,active);
  },
  provide:f=>EditorView.decorations.from(f,value=>value.decorations)
});

class InlineWidget extends WidgetType {
  constructor(type,from,text,raw='') {super();Object.assign(this,{type,from,text,raw});}
  eq(other) {return other.type===this.type&&other.from===this.from&&other.text===this.text&&other.raw===this.raw;}
  toDOM(view) {
    const {type,from,text,raw}=this;
    if (type==='task') {
      const box=document.createElement('input');
      box.type='checkbox';box.checked=text!==' ';box.className='task-box';
      box.ariaLabel=box.checked?'标记为未完成':'标记为完成';
      box.onmousedown=e=>e.preventDefault();
      box.onclick=e=>{
        e.stopPropagation();
        if (view.state.sliceDoc(from,from+3)!==raw) return;
        view.dispatch({changes:{from:from+1,to:from+2,insert:text===' '?'x':' '},userEvent:'input.task'});
        view.focus();
      };
      return box;
    }
    const node=document.createElement('span');
    node.className='inline-widget inline-'+type;
    if (type==='formula') {
      node.innerHTML='<span class="tex" data-tex="'+esc(text)+'">'+esc(text)+'</span>';
      enhance(node).then(()=>{if(node.isConnected)view.requestMeasure();});
    } else if (type==='ref') {
      const [href,label]=text.split('|');
      node.textContent=label;node.title='跳转到对应公式';
      node.classList.add('eq-link');
      node.onmousedown=e=>e.preventDefault();
      node.onclick=e=>{e.preventDefault();e.stopPropagation();view.state.facet(actions).follow(href);};
      return node;
    } else if (type==='image') {
      const info=imageInfo(raw) || (text && {src:text,alt:raw.match(/^!\[([^\]]*)\]/)?.[1]});
      const src=info&&imageUrl(info.src);
      if (src) {
        const img=document.createElement('img');
        img.alt=info.alt||'图像';img.title=info.title||info.alt||'点击编辑图像路径';
        img.referrerPolicy='no-referrer';
        img.onload=()=>{if(node.isConnected)view.requestMeasure();};
        img.onerror=()=>{node.classList.add('image-note');node.textContent='图像未找到 · '+img.alt;};
        img.src=src;node.append(img);
      } else {
        node.classList.add('image-note');
        node.textContent=info?'图像 · '+(info.alt||'未载入'):raw;
        node.title='可在偏好设置中启用远程图像';
      }
    } else if (type==='br') {
      node.append(document.createElement('br'));
    } else if (type==='html') node.innerHTML=sanitize(text);
    else node.textContent=text;
    node.onmousedown=e=>e.preventDefault();
    node.onclick=e=>{
      e.preventDefault();e.stopPropagation();
      activate(view,from+(type==='bullet'?raw.length:type==='image'?2:1));
    };
    return node;
  }
}

function decorateInline(view) {
  const {state}=view,model=state.field(modelField),sel=state.selection.main;
  const items=[],atoms=[];
  const mark=(from,to,cls,attrs)=>{if(to>from)items.push(markClass(cls,attrs).range(from,to));};
  const line=(n,cls)=>items.push(lineClass(cls).range(state.doc.lineAt(n).from));
  const hide=(from,to,widget=null,atomic=false)=>{
    if (to<=from) return;
    // View plugins can only replace text on one line. Keep multiline syntax editable.
    if (to>state.doc.lineAt(from).to) return;
    const dec=Decoration.replace({widget:widget||undefined,inclusive:false}).range(from,to);
    items.push(dec);
    if (atomic) atoms.push(dec);
  };
  const syntax=(from,to,isActive,atomic=false)=>{
    if (isActive) mark(from,to,'syntax-mark');
    else hide(from,to,null,atomic);
  };
  const current=state.doc.lineAt(sel.head);
  line(current.from,'active-line');
  const raw=state.field(blockField).active;
  const shown=new Set();
  for (const {from:lo,to:hi} of view.visibleRanges) {
    model.tree.iterate({from:lo,to:hi,enter(ref) {
      const {name,from,to}=ref;
      if (to<=from || from>state.doc.length || to>state.doc.length) return false;
      if (specialBlocks.has(name)) return false;
      if (name==='Document'||name==='Paragraph'||name==='OrderedList'||name==='BulletList'||name==='Task'||name==='ListItem') return;
      const k=name+':'+from;
      if (shown.has(k)) return;
      shown.add(k);
      const inside=activeWithin(sel,from,to);
      const heading=headingType.exec(name);
      if (heading) {
        const first=state.doc.lineAt(from);
        line(from,'heading h'+heading[2]);
        const marks=ref.node.getChildren('HeaderMark');
        for (const token of marks) {
          if (token.from===from) {
            let end=token.to;
            while (end<first.to && /[ \t]/.test(state.sliceDoc(end,end+1))) end++;
            if (end===first.to || (sel.head>from&&sel.head<end)) mark(from,end,'syntax-mark');
            else hide(from,end,null,true);
          } else if (heading[1]==='Setext') {
            line(token.from,'setext-rule');
            syntax(token.from,token.to,sel.head>=token.from&&sel.head<=token.to,true);
          } else syntax(token.from,token.to,activeWithin(sel,token.from,token.to),true);
        }
        return;
      }
      if (name==='Blockquote') {
        const first=state.doc.lineAt(Math.max(from,lo)).number;
        const last=state.doc.lineAt(Math.min(to,hi)).number;
        for (let i=first;i<=last;i++) line(state.doc.line(i).from,'quote-line');
        return;
      }
      if (name==='QuoteMark') {
        hide(from,to+(state.sliceDoc(to,to+1)===' '?1:0),null,true);return false;
      }
      if (name==='ListMark') {
        const value=state.sliceDoc(from,to);
        const next=ref.node.nextSibling;
        line(from,'list-line');
        if (next?.name==='Task') hide(from,next.from,null,true);
        else if (/^[-*+]$/.test(value)) hide(from,to,new InlineWidget('bullet',from,'•',value),true);
        else mark(from,to,'ordered-marker');
        return false;
      }
      if (name==='TaskMarker') {
        const value=state.sliceDoc(from,to);
        hide(from,to,new InlineWidget('task',from,value[1],value),true);
        if (value[1]!==' ') mark(to,ref.node.parent.to,'completed');
        return false;
      }
      const styles={StrongEmphasis:'strong',Emphasis:'em',Strikethrough:'strike',Subscript:'sub',Superscript:'sup',
        InlineCode:'inline-code',HighlightText:'highlight',InsertText:'underline'};
      if (styles[name]) {
        const opening=ref.node.firstChild,closing=ref.node.lastChild;
        const start=opening?.to??from+2,end=closing?.from??to-2;
        mark(start,end,styles[name]);
        syntax(from,start,inside);
        syntax(end,to,inside);
        if (name==='InlineCode') return false;
        return;
      }
      if (name==='Link'||name==='Autolink') {
        const n=ref.node;
        const markers=n.getChildren('LinkMark'),url=n.getChild('URL');
        const label=markers[0]&&markers[1]?state.sliceDoc(markers[0].to,markers[1].from):'';
        const key=n.getChild('LinkLabel');
        const reference=(key?state.sliceDoc(key.from+1,key.to-1):label).toLowerCase();
        const dest=url ? state.sliceDoc(url.from,url.to) : model.references.get(reference)?.url;
        if (!dest || markers.length<2 || state.doc.lineAt(markers[1].from).to<to) return;
        const href=reference.startsWith('^')?'#'+reference:dest;
        syntax(from,markers[0].to,inside);
        mark(markers[0].to,markers[1].from,reference.startsWith('^')?'footnote':'link',{title:'⌘ 单击打开 '+href,'data-link':href});
        syntax(markers[1].from,to,inside);
        return;
      }
      if (name==='URL'&&ref.node.parent.name!=='Link' && ref.node.parent.name!=='Autolink') {
        mark(from,to,'link',{'data-link':state.sliceDoc(from,to)});return false;
      }
      if (name==='EquationRef') {
        const text=state.sliceDoc(from,to),ref=referenceAt(text,0,model.labels);
        if (ref?.href && !inside) hide(from,to,new InlineWidget('ref',from,ref.href+'|'+ref.text,text));
        return false;
      }
      if (name==='Formula'||name==='Image'||name==='Emoji'||name==='Entity'||name==='HTMLTag') {
        const text=state.sliceDoc(from,to);
        if (inside) { mark(from,to,'editing-inline');return false; }
        if (name==='Formula') hide(from,to,new InlineWidget('formula',from,resolveReferences(inlineFormula(text)?.tex||text,model.labels),text));
        else if (name==='Image') {
          const label=ref.node.getChild('LinkLabel');
          const key=(label && state.sliceDoc(label.from+1,label.to-1)) || text.match(/^!\[([^\]]+)\]/)?.[1];
          const resolved=!ref.node.getChild('URL') && key && model.references.get(key.toLowerCase())?.url;
          hide(from,to,new InlineWidget('image',from,resolved||'',text));
        }
        else if (name==='Emoji') hide(from,to,new InlineWidget('emoji',from,emojiText(text),text));
        else if (name==='Entity') hide(from,to,new InlineWidget('html',from,text,text));
        else if (/^<br\s*\/?>$/i.test(text)) hide(from,to,new InlineWidget('br',from,'',text));
        else if (/^<img\s/i.test(text)) hide(from,to,new InlineWidget('html',from,text,text));
        else {
          const pair=/^<(u|mark|kbd|sup|sub|b|i|strong|em|s)>$/i.exec(text);
          if (pair) {
            const end=state.doc.lineAt(to).to;
            const closing='</'+pair[1]+'>',i=state.sliceDoc(to,end).indexOf(closing);
            if (i>=0) {
              const cls=({u:'underline',mark:'highlight',kbd:'inline-code',strong:'strong',b:'strong',i:'em',s:'strike'})[pair[1]]||pair[1];
              mark(to,to+i,cls);
              if (!activeWithin(sel,from,to+i+closing.length)) {
                hide(from,to);hide(to+i,to+i+closing.length);
              }
            }
          }
        }
        return false;
      }
      if (name==='Escape'&&!inside) hide(from,from+1);
    }});
  }
  return {decorations:Decoration.set(items,true),atoms:Decoration.set(atoms,true)};
}
const inlinePlugin=ViewPlugin.fromClass(class {
  constructor(view){Object.assign(this,decorateInline(view));}
  update(u) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.startState.field(blockField)!==u.state.field(blockField))
      Object.assign(this,decorateInline(u.view));
  }
},{decorations:value=>value.decorations,provide:plugin=>EditorView.atomicRanges.of(view=>view.plugin(plugin)?.atoms || Decoration.none)});
export const liveExtensions=()=>[editField,blockField,inlinePlugin];
export const activeBlock = state=>state.field(blockField,false)?.active;
