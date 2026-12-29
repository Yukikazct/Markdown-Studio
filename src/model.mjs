import {describe,referenceAt} from './equations.mjs';
import {parser, GFM, Subscript, Superscript, Emoji} from '@lezer/markdown';
import {TreeFragment} from '@lezer/common';

export const isToc = line => /^\s{0,3}\[toc\]\s*$/i.test(line);
export const isSeparator = row => /^\s{0,3}\|?(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*(?::?-+:?)?[ \t]*$/.test(row);
export const noHeader = (row,next) => row.trim().startsWith('|') && isSeparator(row) && /^\s*\|/.test(next || '');
export const cleanText = s => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/<[^>]+>/g,'')
  .replace(/(\*\*|__|~~|==|`|\*)(.*?)\1/g,'$2').replace(/\\([\\`*_{}\[\]()#+.!~-])/g,'$1').trim();
export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
export const slugBase = text => cleanText(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu,'').replace(/\s+/g,'-') || 'section';
export function nameHeadings(headings) {
  const seen = new Set(), counts = new Map(), stack=[];
  return headings.map((h,i)=>{
    const base = slugBase(h.title);
    let id=base, n=counts.get(base)||0;
    while (seen.has(id)) id=base+'-'+(++n);
    seen.add(id);
    counts.set(base,n);
    while (stack.length && headings[stack.at(-1)].level>=h.level) stack.pop();
    const entry={...h,id,parent:stack.at(-1)??-1,depth:stack.length,branch:headings[i+1]?.level>h.level};
    stack.push(i);
    return entry;
  });
}

export function inlineFormula(s, i=0) {
  const pair = s.startsWith('\\(',i) ? ['\\(','\\)'] : s.startsWith('\\[',i) ? ['\\[','\\]'] :
    s.startsWith('$$',i) ? ['$$','$$'] : s[i]==='$' ? ['$','$'] : null;
  if (!pair) return null;
  const [open, close]=pair;
  const start=i+open.length;
  if (open==='$' && (/\s/.test(s[start]) || s[i-1]==='$')) return null;
  for (let j=start; j<s.length; j++) {
    if (s[j]==='\n') break;
    if (s.startsWith(close,j)) {
      const end=j+close.length;
      if (j===start || (open==='$' && (/\s/.test(s[j-1]) || /\d/.test(s[end])))) return null;
      return {end,tex:s.slice(start,j),display:open==='$$'||open==='\\['};
    }
    if (s[j]==='\\') j++;
  }
  return null;
}
export function formulaBlock(line) {
  const s=line.trim();
  if (/^\$\$/.test(s)) return {open:'$$',close:'$$'};
  if (/^\\\[/.test(s)) return {open:'\\[',close:'\\]'};
  return null;
}
export function blockTeX(raw) {
  const text=raw.trim();
  const p=formulaBlock(text);
  if (!p || text.length<4 || !text.endsWith(p.close)) return null;
  return text.slice(2,-2).trim();
}

// Only consume a display equation or YAML header when its closing delimiter exists.
// A partially typed opening marker must not swallow the rest of the document.
const sources = new WeakMap();
export function completeBlock(source,start,line) {
  const pair=formulaBlock(line);
  if (!pair && !/^---\s*$/.test(line)) return false;
  if (pair) {
    const inner=line.trim().slice(2);
    if (inner.endsWith(pair.close)) return true;
    if (inner.includes(pair.close)) return false;
  }
  if (!source) return false;
  for (let pos=start+line.length+1;pos<source.length;) {
    const eol=source.indexOf('\n',pos);
    const next=source.slice(pos,eol<0?source.length:eol).trim();
    if (/^(`{3,}|~{3,})/.test(next)) return false;
    if (pair && next.startsWith(pair.open) && next!==pair.close) return false;
    if (pair?next.endsWith(pair.close):/^(---|\.\.\.)$/.test(next)) return true;
    if (eol<0) break;
    pos=eol+1;
  }
  return false;
}

const blockStart = (cx,line) => {
  if (line.indent>=4 || cx.depth>1) return '';
  const text=line.text;
  if (isToc(text)) return 'ContentsBlock';
  if (text.includes('|') && noHeader(text,cx.peekLine())) return 'SimpleTable';
  if (cx.lineStart===0 && /^---\s*$/.test(text) && /^[\w\u3400-\u9fff ._-]+:/.test(cx.peekLine()) && completeBlock(sources.get(cx),cx.lineStart,text)) return 'FrontMatter';
  if (formulaBlock(text) && completeBlock(sources.get(cx),cx.lineStart,text)) return 'FormulaBlock';
  return '';
};
const extra = {
  defineNodes:['ContentsBlock','SimpleTable','FrontMatter','FormulaBlock'].map(name=>({name,block:true})).concat([
    {name:'Formula'}, {name:'EquationRef'}, {name:'HighlightText'}, {name:'InsertText'}
  ]),
  parseBlock:[{
    name:'StudioBlock',before:'HorizontalRule',
    endLeaf(cx,line) { return !!blockStart(cx,line) && !isSeparator(line.text); },
    parse(cx,line) {
      const type=blockStart(cx,line);
      if (!type) return false;
      const start=cx.lineStart;
      if (type==='FormulaBlock' || type==='FrontMatter') {
        const p=formulaBlock(line.text);
        if (!p || line.text.trim().length<=2 || !line.text.trimEnd().endsWith(p.close)) {
          while (cx.nextLine()) {
            if (p ? line.text.trimEnd().endsWith(p.close) : /^(?:---|\.\.\.)\s*$/.test(line.text)) break;
          }
        }
      } else if (type==='SimpleTable') {
        while (/^\s*\|/.test(cx.peekLine())) if (!cx.nextLine()) break;
      }
      const end=cx.lineStart+line.text.length;
      cx.nextLine();
      cx.addElement(cx.elt(type,start,end));
      return true;
    }
  }],
  parseInline:[{
    name:'StudioInline',before:'Escape',
    parse(cx,ch,pos) {
      if (ch===36 || ch===92) {
        const ref=referenceAt(cx.text,pos-cx.offset);
        if (ref) return cx.addElement(cx.elt('EquationRef',pos,pos+ref.raw.length));
        const result=inlineFormula(cx.text,pos-cx.offset);
        if (result) return cx.addElement(cx.elt('Formula',pos,result.end+cx.offset));
      } else if (ch===61 || ch===43) {
        const mark=ch===61?'==':'++';
        const i=pos-cx.offset;
        if (!cx.text.startsWith(mark,i)) return -1;
        const close=cx.text.indexOf(mark,i+2);
        if (close>i+2 && !cx.text.slice(i,close).includes('\n'))
          return cx.addElement(cx.elt(ch===61?'HighlightText':'InsertText',pos,close+2+cx.offset));
      }
      return -1;
    }
  }]
};
export const liveParser=parser.configure([extra,GFM,Subscript,Superscript,Emoji]);
export const headingType = /^(ATX|Setext)Heading([1-6])$/;
export const specialBlocks = new Set(['Table','SimpleTable','ContentsBlock','FormulaBlock','FencedCode','CodeBlock','HorizontalRule','HTMLBlock','FrontMatter']);
// When both parses contain the very same top-level paragraph boundaries,
// only source offsets beyond it can change. Keep the other syntax metadata
// immutable so undo, folding and duplicate equation labels remain consistent.
function paragraphUpdate(previous,tree,ranges) {
  if (ranges.length!==1)return;
  const {fromA,toA,fromB,toB}=ranges[0];
  function containing(tree,from,to) {
    let block=tree.topNode.childAfter(from);
    if(!block || block.from>from)block=tree.topNode.childBefore(from);
    if(block?.name==='Paragraph' && block.from<=from && block.to>=to)return block;
  }
  const left=containing(previous.tree,fromA,toA),right=containing(tree,fromB,toB);
  const shift=tree.length-previous.tree.length;
  if(!left || !right || left.from!==right.from || left.to+shift!==right.to)return;
  if (!shift)return {...previous,tree};
  const after=left.to;
  const headings=previous.headings.map(h=>{
    if(h.end<after)return h;
    if(h.from<after)return {...h,end:h.end+shift};
    return {...h,from:h.from+shift,to:h.to+shift,end:h.end+shift};
  });
  const moved=new Map();
  const relocate=item=>{
    if(item.from<after)return item;
    if(!moved.has(item))moved.set(item,{...item,from:item.from+shift});
    return moved.get(item);
  };
  const equations=previous.equations.map(relocate);
  const blocks=previous.blocks.map(b=>{
    if(b.from<after)return b;
    const next={...b,from:b.from+shift,to:b.to+shift};
    if (b.equation)next.equation=relocate(b.equation);
    return next;
  });
  const adjust=map=>new Map(Array.from(map,([key,value])=>[key,relocate(value)]));
  return {tree,blocks,headings,equations,references:adjust(previous.references),labels:adjust(previous.labels)};
}
export function analyze(text, previous, changes) {
  let fragments=[];
  const delta=[];
  if (previous && changes) {
    changes.iterChangedRanges((fromA,toA,fromB,toB)=>delta.push({fromA,toA,fromB,toB}));
    fragments=TreeFragment.applyChanges(TreeFragment.addTree(previous.tree),delta);
  }
  const context=liveParser.startParse(text,fragments);
  sources.set(context,text);
  let tree;
  do { tree=context.advance(); } while (!tree);
  if (previous && delta.length) {
    const updated=paragraphUpdate(previous,tree,delta);
    if(updated)return updated;
  }
  const blocks=[], entries=[], references=new Map(), equations=[], labels=new Map();
  tree.iterate({enter(ref) {
    const {name,from,to}=ref;
    const match=headingType.exec(name);
    if (match) {
      const raw=text.slice(from,to);
      const title=match[1]==='ATX'?raw.replace(/^#+[ \t]*/,'').replace(/[ \t]+#+[ \t]*$/,''):
        raw.replace(/\n\s*[=-]+\s*$/,'').replaceAll('\n',' ');
      entries.push({from,to,level:+match[2],title:cleanText(title)||'无标题'});
      return false;
    }
    if (specialBlocks.has(name)) {
      const block={name,from,to};
      if (name==='FormulaBlock') {
        const tex=blockTeX(text.slice(from,to));
        if (tex!==null) {
          const equation=describe(tex,equations.length+1,from);
          if (equation.label && !labels.has(equation.label)) labels.set(equation.label,equation);
          equations.push(equation);block.equation=equation;
        }
      }
      blocks.push(block);
      return false;
    }
    if (name==='LinkReference') {
      const match=/^\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/.exec(text.slice(from,to));
      if (match) references.set(match[1].toLowerCase(),{url:match[2]||match[3],from});
    }
    if (name==='Paragraph'||name==='Task') return false;
  }});
  const headings=nameHeadings(entries),stack=[];
  for (const h of headings) {
    while (stack.length && stack.at(-1).level>=h.level) stack.pop().end=Math.max(0,h.from-1);
    stack.push(h);
  }
  for (const entry of stack) entry.end=text.length;
  return {tree,blocks,headings,references,equations,labels};
}

export function contentsHtml(headings) {
  return '<nav class="toc" aria-label="文档目录">'+(headings.length ?
    headings.map(h=>'<a class="toc-depth-'+h.depth+'" href="#'+escapeHtml(h.id)+'">'+escapeHtml(h.title)+'</a>').join('') :
    '<span>添加标题后将自动生成目录</span>')+'</nav>';
}

export function cellsWithBounds(raw) {
  const cells=[];
  let start=0, escaped=false;
  for (let i=0;i<=raw.length;i++) {
    if (i===raw.length || (raw[i]==='|' && !escaped)) {
      const value=raw.slice(start,i);
      cells.push({start,end:i,value:value.trim(),left:value.match(/^\s*/)[0],right:value.match(/\s*$/)[0]});
      start=i+1;
    }
    escaped=raw[i]==='\\' && !escaped;
  }
  if (!cells[0].value && /^\s*\|/.test(raw)) cells.shift();
  if (!cells.at(-1)?.value && /\|\s*$/.test(raw)) cells.pop();
  return cells;
}
export function parseTable(raw) {
  const lines=raw.split('\n');
  const separator=isSeparator(lines[0])?0:1;
  const cells=lines.map(cellsWithBounds);
  const columns=cells.reduce((n,r)=>Math.max(n,r.length),0);
  const rows=cells.map(row=>Array.from({length:columns},(_,i)=>row[i]?.value??''));
  const align=rows[separator].map(v=>v.startsWith(':') ? v.endsWith(':')?'center':'left' : v.endsWith(':')?'right':'');
  return {lines,columns,rows,cells,separator,align};
}
export function updateCell(table,row,col,content) {
  const newValue=content.replace(/\r\n?|\n/g,'<br>').replace(/(\\*)\|/g,(_,slashes)=>slashes+(slashes.length%2?'':'\\')+'|');
  const lines=table.lines.slice();
  const cell=table.cells[row][col];
  if (!cell) {
    const rowData=table.rows[row].slice();
    rowData[col]=newValue;
    lines[row]='| '+rowData.join(' | ')+' |';
  } else if (cell.value!==newValue) {
    const before=lines[row].slice(0,cell.start), after=lines[row].slice(cell.end);
    const split=Math.ceil(cell.left.length/2);
    const left=cell.value?cell.left:cell.left.slice(0,split);
    const right=cell.value?cell.right:cell.left.slice(split);
    lines[row]=before+left+newValue+right+after;
  }
  return lines.join('\n');
}
export const tableText = rows => rows.map(row=>'| '+row.join(' | ')+' |').join('\n');
export const makeTable = (n,m)=>tableText([Array.from({length:m},(_,i)=>'列 '+(i+1)),
  Array(m).fill('---'),...Array.from({length:n},()=>Array(m).fill(''))]);
