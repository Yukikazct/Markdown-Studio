import {templateOf} from './templates.mjs';

export const formats={paper:'课程论文',report:'实验与项目报告',notes:'课堂笔记'};
export const pageSizes={A4:[210,297],A5:[148,210],Letter:[215.9,279.4]};
export const fonts={'宋体':'宋体','黑体':'黑体','微软雅黑':'微软雅黑','楷体':'楷体','仿宋':'仿宋',
  '等线':'等线','方正小标宋简体':'方正小标宋简体','华文中宋':'华文中宋'};
export const sizes={9:'小五',10.5:'五号',12:'小四',14:'四号',15:'小三',16:'三号',18:'小二',22:'二号',24:'小一',26:'一号'};
export const sizeLabel=n=>sizes[n]?sizes[n]+' ('+n+' 磅)':n+' 磅';
const faceNames={simsun:'宋体',simhei:'黑体','microsoft yahei':'微软雅黑',kaiti:'楷体',fangsong:'仿宋',dengxian:'等线'};
export function safeFont(name,defaultValue='') {
  const trimmed=typeof name==='string'?name.trim():'';
  if (!/^[\p{L}\p{N} ._()-]{1,52}$/u.test(trimmed)) return defaultValue;
  return Object.hasOwn(faceNames,trimmed.toLowerCase())?faceNames[trimmed.toLowerCase()]:trimmed;
}
const fontName=font=>'"'+safeFont(font,'宋体')+'"';
const range=(n,lo,hi,fallback)=>Number.isFinite(n) && n>=lo && n<=hi?n:fallback;
const bool=(v,fallback)=>typeof v==='boolean'?v:fallback;
const type=(v,values,fallback)=>typeof v==='string' && Object.hasOwn(values,v)?v:fallback;
const paragraph=(size,font='宋体',overrides={})=>({font,latin:'Times New Roman',size,leading:1.5,
  exact:0,before:0,after:0,indent:0,bold:false,align:'left',...overrides});
export function preset(key='paper',paper='A4') {
  const notes=key==='notes',report=key==='report';
  const body=paragraph(notes?10.5:12,notes?'微软雅黑':'宋体',{
    indent:notes?0:2,after:notes?6:report?3:0,align:notes?'left':'both'
  });
  const heading=(size,extra={})=>paragraph(size,notes?'微软雅黑':'黑体',{leading:1.35,bold:true,before:12,after:6,...extra});
  const margin=notes?19:25.4;
  return {key:type(key,formats,'paper'),paper:type(paper,pageSizes,'A4'),margins:[margin,margin,margin,margin],
    pageNumbers:true,body,title:heading(notes?18:report?18:22,{before:0,after:12,align:notes?'left':'center'}),
    heading1:heading(notes?14:16),heading2:heading(notes?12:14),heading3:heading(12)};
}
export function normalizePublication(input) {
  const v=input||{},base=preset(v.key,v.paper);
  base.pageNumbers=bool(v.pageNumbers,true);
  base.margins=base.margins.map((m,i)=>range(v.margins?.[i],8,44,m));
  for (const key of ['title','heading1','heading2','heading3','body']) {
    const p=v[key]||{},b=base[key];
    b.font=safeFont(p.font,b.font);b.latin=safeFont(p.latin,b.latin);
    b.size=range(p.size,8,36,b.size);
    b.leading=range(p.leading,1,3,b.leading);
    b.exact=range(p.exact,10,60,0);
    b.before=range(p.before,0,72,b.before);b.after=range(p.after,0,72,b.after);
    b.indent=range(p.indent,0,4,b.indent);
    b.bold=bool(p.bold,b.bold);
    if (['center','both','left','right'].includes(p.align)) b.align=p.align;
  }
  return base;
}
export function defaultPublication(text,prefs={}) {
  return preset(templateOf(text)?.layout||'paper',prefs.paper);
}
export function pageMetrics(format) {
  const [width,height]=pageSizes[format.paper];
  const [top,right,bottom,left]=format.margins;
  return {width,height,top,right,bottom,left,contentWidth:width-right-left,contentHeight:height-bottom-top};
}
// Estimate only small, ordinary paragraphs. Constraining every paragraph can
// leave large holes on a small page or force an oversized block to overflow.
export function keepShortParagraphs(root,format) {
  const {contentWidth,contentHeight}=pageMetrics(format),s=format.body;
  const chars=Math.max(1,Math.floor(contentWidth*72/25.4/s.size));
  const lineHeight=s.exact||s.size*s.leading*1.15;
  const budget=contentHeight*72/25.4*.25;
  const short=new Map();
  for (const el of root.children) {
    if (el.tagName!=='P') continue;
    el.classList.remove('doc-keep','doc-follow');
    if (el.matches('.doc-image,.doc-meta,.doc-caption,.doc-bib') || el.querySelector('br,img,svg,.tex')) continue;
    const lines=Math.ceil((el.textContent.length+s.indent)/chars);
    const height=lines*lineHeight+s.before+s.after;
    if (lines>4 || height>budget) continue;
    el.classList.add('doc-keep');
    short.set(el,height);
  }
  // Keep a two-paragraph section together when its text takes at most a
  // quarter of a page. Never chain these across headings or longer sections.
  const heading='h1,h2,h3,h4,h5,h6';
  for (const [el,height] of short) {
    const next=el.nextElementSibling;
    if (!short.has(next) || !el.previousElementSibling?.matches(heading)) continue;
    if (next.nextElementSibling && !next.nextElementSibling.matches(heading)) continue;
    if (height+short.get(next)<=budget) el.classList.add('doc-follow');
  }
}
export function styleSummary(style) {
  return [style.font,sizeLabel(style.size),style.bold?'加粗':'',style.exact?'固定 '+style.exact+' 磅':+style.leading.toFixed(2)+' 倍行距',
    style.indent?'首行 '+ +style.indent.toFixed(1)+' 字':''].filter(Boolean).join('，');
}
function paragraphCss(s) {
  return 'font-family:'+fontName(s.latin)+','+fontName(s.font)+',"SimSun",serif;font-size:'+s.size+
    'pt;line-height:'+(s.exact?s.exact+'pt':s.leading)+';font-weight:'+(s.bold?'700':'400')+
    ';text-indent:'+s.indent+'em;text-align:'+(s.align==='both'?'justify':s.align)+
    ';margin:'+s.before+'pt 0 '+s.after+'pt;letter-spacing:normal;';
}
export function publicationCss(input,print=false) {
  const f=normalizePublication(input);
  const {width,height}=pageMetrics(f);
  const r='.prose.publication';
  const rules=(suffix,css)=>r+suffix+'{'+css+'}\n';
  return (print?'@page{size:'+width+'mm '+height+'mm;margin:'+f.margins.map(n=>n+'mm').join(' ')+';'+
    (f.pageNumbers?'@bottom-center{content:counter(page);font:10.5pt "Times New Roman";color:#454545}':'')+'}\n':'')+
    rules('',paragraphCss(f.body)+'--ink:#161616;--paper:#fff;--muted:#505050;--row:#f7f8fa;--mark:#fff0a5;'+
      '--table-border:#a4a7ac;--hairline:#ddd;--link:#145188;--code-bg:#f4f6f8;--quote:#3e4650;--quotebar:#999;'+
      'margin:0;max-width:none;letter-spacing:normal;text-indent:0;color:var(--ink);background:#fff;overflow-wrap:anywhere;')+
    rules(' :is(h1,h2,h3,h4,h5,h6)','color:var(--ink);border:0;padding:0;break-after:avoid;')+
    rules(' .doc-title',paragraphCss(f.title))+
    ['heading1','heading2','heading3'].map((key,i)=>rules(' .doc-'+key,paragraphCss(f[key]))).join('')+
    rules(' >p',paragraphCss(f.body))+
    rules(' :is(.doc-meta,.doc-image,.doc-caption)','font-size:10.5pt;text-align:center;line-height:1.5;text-indent:0;margin:4pt 0 7pt')+
    rules(' .doc-caption','break-after:avoid')+
    rules(' :is(ul,ol,table,.math-block,pre,blockquote,.diagram)','margin:6pt 0;text-indent:0;')+
    rules(' table','width:100%;display:table;font-size:10.5pt;line-height:1.35;border-collapse:collapse;table-layout:auto')+
    rules(' :is(th,td)','padding:5pt 6pt;overflow-wrap:anywhere;border:1px solid var(--table-border)')+
    rules(' th','font-weight:700;background:#eef2f6')+
    rules(' pre','white-space:pre-wrap;overflow-wrap:anywhere;color:#222;font-size:10pt;line-height:1.4')+
    rules(' :is(img,.diagram svg)','max-width:100%;max-height:'+Math.floor(pageMetrics(f).contentHeight*.85)+'mm;object-fit:contain')+
    rules(' :is(p,li)','orphans:2;widows:2')+rules(' .lang-label','display:none')+
    rules(' .doc-keep','break-inside:avoid')+rules(' .doc-follow','break-after:avoid')+
    rules(' .footnote-backref','display:none')+rules(' .footnotes','font-size:9pt;line-height:1.5;')+
    rules(' :is(.doc-refs,.doc-bib)','text-indent:0')+
    rules(' .doc-bib','font-size:10.5pt;line-height:1.5;text-align:left;margin:3pt 0;')+
    rules(' .tex-block','max-width:100%;overflow:visible')+
    rules(' .tex-block svg','max-width:100%')+
    rules(' .tex','text-indent:0;');
}
export function classify(root) {
  const heading=root.querySelector('h1,h2,h3,h4,h5,h6');
  const hasTitle=heading?.tagName==='H1' && root.querySelectorAll('h1').length===1;
  let references=false;
  for (const h of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const n=Math.min(3,+h.tagName[1]-(hasTitle?1:0));
    h.classList.add(n===0?'doc-title':'doc-heading'+n);
  }
  for (const block of root.children) {
    if (/^H[1-6]$/.test(block.tagName)) references=/(?:参考文献|参考资料|引用文献|references|bibliography)\s*[:：]?$/i.test(block.textContent.trim());
    if (block.tagName!=='P') continue;
    if (block.querySelector('img') && !block.textContent.trim()) block.classList.add('doc-image');
    else if (/^(课程|学号|班级|姓名|日期)[\s：]/.test(block.textContent.trim()) && block.querySelector('strong')) block.classList.add('doc-meta');
    else if (/^[图表]\s*[\d一二三四五六七八九十]+[.．\-\s]/.test(block.textContent.trim())) block.classList.add('doc-caption');
    else if (references) block.classList.add('doc-bib');
  }
  root.classList.add('publication');
  return root;
}
export function suggestedBase(doc,text) {
  const filename=doc.path?doc.name.replace(/\.[^.]+$/,''):'';
  const heading=text.match(/^#\s+(.+)$/m)?.[1]?.replace(/[*_~]/g,'').trim();
  const id=/\*\*学号\*\*　([^　\n]+)/.exec(text)?.[1]?.trim();
  const name=/\*\*姓名\*\*　([^　\n]+)/.exec(text)?.[1]?.trim();
  const title=heading && !heading.startsWith('【填写：')?heading:filename||doc.name||'作业';
  return [...[id,name,title].filter(Boolean).join('_').replace(/[\\/:*?"<>|]/g,'-')].slice(0,88).join('');
}
