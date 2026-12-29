import {analyze,slugBase,cellsWithBounds,tableText} from './model.mjs';
import {presentSections} from './course-rules.mjs';

const omit=new Set(['FrontMatter','InlineCode','FencedCode','CodeBlock','HTMLBlock','HTMLTag','Comment','CommentBlock','LinkReference','URL','ContentsBlock']);
const section=/^(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:参考文献|参考资料|引用文献|文献目录|References|Bibliography)\s*[:：]?$/i;
const labelRef=/\\(?:ref|eqref)\{([^}\n]{1,100})\}/g;
const placeholder=/【填写：([^\n】]{1,300})】|\b(?:TODO|FIXME|TBD)\b|\{\{[^{}\n]{1,50}\}\}/gi;
const residue=/\uE200[^\uE201\n]{1,512}\uE201|:contentReference\[oaicite:[^\n]{0,120}?\}\s*|【\d+†[^】\n]{1,120}】|\[citation:\s*\d+\]|\bturn\d+(?:search|file|view|news)\d+\b/gi;
// markdown-it drops extra body cells. Widen only the header of a temporary
// copy, retaining the original line numbers and source for diagnostics.
export function deliveryText(text,model=analyze(text)) {
  let at=0;
  const chunks=[];
  for (const {name,from,to} of model.blocks) {
    if (name!=='Table' && name!=='SimpleTable') continue;
    const lines=text.slice(from,to).split('\n');
    const width=lines.reduce((n,line)=>Math.max(n,cellsWithBounds(line).length),0);
    if (width*lines.length>50000 || width>256)
      throw Error('表格过大，请先拆分为较小的表格再导出。');
    if (name!=='Table' || lines.length<2) continue;
    const header=cellsWithBounds(lines[0]).map(c=>c.value);
    if (header.length>=width) continue;
    const rule=cellsWithBounds(lines[1]).map(c=>c.value);
    while (header.length<width) header.push('');
    while (rule.length<width) rule.push('---');
    chunks.push(text.slice(at,from),tableText([header,rule]));
    at=from+lines[0].length+1+lines[1].length;
  }
  return chunks.join('')+text.slice(at);
}
export function locationIndex(text) {
  const starts=[0];
  for (let i=0;i<text.length;i++) if (text[i]==='\n') starts.push(i+1);
  return {
    line(at){
      let a=0,b=starts.length;
      while (a+1<b) {
        const i=(a+b)>>1;
        if (starts[i]<=at) a=i; else b=i;
      }
      return a+1;
    },
    at(line){return starts[line-1]??text.length;},
    end(line){return starts[line]===undefined?text.length:starts[line]-1;}
  };
}
export function review(text,model=analyze(text)) {
  const locations=locationIndex(text);
  const issues=[],equations=new Set(),anchors=new Set(),hidden=[],math=[],headings=[];
  const add=(code,title,from,to=from,severity='warning')=>{
    if (issues.length>=300) return;
    from=Math.min(text.length,Math.max(0,from));
    to=Math.min(text.length,Math.max(from,to));
    issues.push({code,title,from,to,line:locations.line(from),severity});
  };
  if (!text.trim()) add('empty','文稿为空',0,0,'error');
  let lastLevel=0;
  const sources=model.headings.find(h=>section.test(h.title));
  const inSources=pos=>sources && pos>=sources.from && pos<=sources.end;
  for (const h of model.headings) {
    anchors.add(h.id);anchors.add(h.title);
    headings.push([h.from,h.to]);
    if (lastLevel && h.level>lastLevel+1) add('level','标题层级从 '+lastLevel+' 跳到 '+h.level,h.from,h.to);
    lastLevel=h.level;
  }
  for (const eq of model.equations) {
    anchors.add(eq.id);
    if (!eq.label) continue;
    anchors.add(eq.label);
    if (equations.has(eq.label)) add('duplicateEquation','公式标签重复 '+eq.label,eq.from,eq.from+2,'error');
    equations.add(eq.label);
  }
  function findReferences(raw,base) {
    for (const m of raw.matchAll(labelRef))
      if (!model.labels.has(m[1])) add('equationRef','找不到公式标签 '+m[1],base+m.index,base+m.index+m[0].length,'error');
  }
  model.tree.iterate({enter({name,from,to,node}){
    if (name==='FencedCode') {
      const raw=text.slice(from,to),lines=raw.split('\n');
      const token=/^ {0,3}(\x60{3,}|~{3,})/.exec(lines[0])?.[1];
      if (token && (lines.length===1 || !new RegExp('^ {0,3}'+token[0]+'{'+token.length+',}\\s*$').test(lines.at(-1))))
        add('fence','代码块缺少结束标记',from,from+token.length,'error');
    }
    if (omit.has(name)) {hidden.push([from,to]);return false;}
    if (name==='Image') {hidden.push([from,to]);return false;}
    if (name==='Formula'||name==='FormulaBlock') {
      math.push([from,to]);findReferences(text.slice(from,to),from);return false;
    }
    if (name==='Link') {
      const url=node.getChild('URL');
      if (url) {
        const src=text.slice(url.from,url.to);
        if (src.startsWith('#') && src.length>1) {
          let key=src.slice(1);
          try {key=decodeURIComponent(key);} catch {}
          if (!anchors.has(key) && !anchors.has(slugBase(key)) && !model.references.has(key.toLowerCase()) && !/^fn/.test(key))
            add('anchor','找不到文内链接 '+key.slice(0,50),url.from,url.to);
        }
      }
    }
    if (name==='Table'||name==='SimpleTable') {
      let row=from,expected;
      for (const line of text.slice(from,to).split('\n')) {
        const n=cellsWithBounds(line).length;
        if (expected && n!==expected && line.trim()) add('table','这一行有 '+n+' 列，表头有 '+expected+' 列',row,row+line.length,'error');
        if (!expected) expected=n;
        row+=line.length+1;
      }
    }
  }});
  function mask(parts) {
    let at=0;
    const chunks=[];
    for (const [a,b] of parts.sort((x,y)=>x[0]-y[0])) {
      if (b<=at) continue;
      if (a>at) chunks.push(text.slice(at,a));
      chunks.push(text.slice(Math.max(a,at),b).replace(/[^\n]/g,' '));at=b;
    }
    return chunks.join('')+text.slice(at);
  }
  const visible=mask([...hidden,...math]);
  findReferences(visible,0);
  for (const m of visible.matchAll(placeholder)) add('placeholder','待填写 '+(m[1]||m[0]).slice(0,44),m.index,m.index+m[0].length,'error');
  for (const m of visible.matchAll(residue)) add('artifact','对话中的引用标记需要换成可查的来源',m.index,m.index+m[0].length,'error');
  for (const m of visible.matchAll(/^[ \t]{0,3}[-+*]\s+\[ \]\s+/gm)) add('task','有尚未勾选的任务',m.index,m.index+m[0].length);
  for (const m of visible.matchAll(/(?<!\\)(?:\$\$|\\[\[\]()])/g)) add('delimiter','公式分隔符可能没有配对',m.index,m.index+m[0].length);
  for (const m of visible.matchAll(/^(?:<{7} .+|>{7} .+)$/gm)) add('merge','发现未处理的合并标记',m.index,m.index+m[0].length,'error');
  const bibliography=new Map(),cited=new Map(),footnotes=new Set(),footRefs=[];
  for (const m of visible.matchAll(/^\s{0,3}\[\^([^\]\n]{1,80})\]:/gm)) footnotes.add(m[1]);
  for (const m of visible.matchAll(/\[\^([^\]\n]{1,80})\](?!:)/g)) footRefs.push(m);
  for (const m of footRefs) if (!footnotes.has(m[1]) && !model.references.has('^'+m[1].toLowerCase()))
    add('footnote','未找到脚注 '+m[1],m.index,m.index+m[0].length);
  if (sources) {
    const body=visible.slice(sources.from,sources.end+1);
    for (const m of body.matchAll(/^[ \t]*(?:\[(\d{1,4})\]|(\d{1,4})[.、])(?=\D|$)/gm)) {
      const n=Number(m[1]||m[2]),pos=m.index+sources.from;
      if (bibliography.has(n)) add('duplicateSource','参考文献编号 ['+n+'] 重复',pos,pos+m[0].length,'error');
      else bibliography.set(n,pos);
    }
  }
  for (const m of visible.matchAll(/(?<![!\w\\])\[(\d{1,4}(?:\s*[,，\-–]\s*\d{1,4})*)\](?!\s*[(\[:])/g)) {
    if (inSources(m.index) || model.references.has(m[1].toLowerCase())) continue;
    for (const part of m[1].split(/[,，]/)) {
      const [a,b=a]=part.split(/[-–]/).map(Number);
      if (a<=0 || b<a || b-a>100) continue;
      for (let i=a;i<=b;i++) if (!cited.has(i)) cited.set(i,m);
    }
  }
  for (const [n,m] of cited) if (!bibliography.has(n))
    add('missingSource','请核对引文 ['+n+']，未找到对应编号',m.index,m.index+m[0].length);
  if (cited.size) for (const [n,pos] of bibliography) if (!cited.has(n))
    add('unusedSource','未在正文识别到对 ['+n+'] 的引用',pos,pos+String(n).length+2);
  const prose=mask([...hidden,...math,...headings,...(sources?[[sources.from,sources.end+1]]:[])])
    .replace(placeholder,' ').replace(residue,' ').replace(/https?:\/\/\S+/g,' ');
  const han=prose.match(/\p{Script=Han}/gu)?.length||0;
  const words=prose.match(/[a-zA-Z]+(?:[’'-][a-zA-Z]+)*/g)?.length||0;
  return {issues,add,locations,han,words,total:han+words,math:math.length,sources:bibliography.size,sections:presentSections(model.headings,visible),
    tables:model.blocks.filter(b=>b.name==='Table'||b.name==='SimpleTable').length};
}
