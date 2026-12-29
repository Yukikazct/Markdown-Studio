import {unzipSync} from 'fflate';
import {normalizePublication,pageSizes,safeFont} from './publication.mjs';

// Read a narrow allowlist in memory. Never unpack to disk, resolve a package
// relationship, run a macro, or include a sample's text in a saved preset.
const allowed=new Map([['word/document.xml',8],['word/styles.xml',3],['word/theme/theme1.xml',1]]);
export function sampleParts(bytes) {
  if (bytes.length>32*1024*1024) throw Error('请选择不超过 32 MB 的 .docx 样稿。');
  const names=new Set();
  let count=0,parts;
  try {
    parts=unzipSync(bytes,{filter:part=>{
      const {name,originalSize,size}=part;
      if (++count>4000) throw Error();
      if (!allowed.has(name)) return false;
      const limit=allowed.get(name)*1024*1024;
      if (names.has(name) || Math.max(size,originalSize)>limit) throw Error();
      names.add(name);
      return true;
    }});
  } catch {throw Error('样稿无法读取。请使用未加密、结构完整且大小适中的 .docx 文件。');}
  if (!parts['word/document.xml']) throw Error('没有找到 Word 正文。请用 Word 或 WPS 另存为 .docx。');
  return parts;
}
const children=(element,name)=>Array.from(element?.children||[]).filter(c=>c.localName===name);
const child=(element,name)=>children(element,name)[0];
const find=(el,name)=>[...el?.getElementsByTagNameNS('*',name)||[]];
const attr=(node,name='val')=>node?.getAttribute('w:'+name)??node?.getAttribute(name)??undefined;
const number=(el,name='val')=>Number(attr(el,name));
const mm=twips=>Math.round(twips*25.4/1440*10)/10;
const round=x=>Math.round(x*100)/100;
function xml(data) {
  if (!data) return null;
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('不支持含自定义实体的 Word 样稿。');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('样稿内容损坏，请另存为新的 .docx 后重试。');
  return doc.documentElement;
}
function family(theme) {
  const result={};
  for (const k of ['major','minor']) {
    const fonts=find(theme,k+'Font')[0];
    result[k+'EastAsia']=attr(children(fonts,'font').find(f=>attr(f,'script')==='Hans'),'typeface')||attr(child(fonts,'ea'),'typeface');
    result[k+'Ascii']=attr(child(fonts,'latin'),'typeface');
  }
  return result;
}
function readRun(root,theme) {
  const font=child(root,'rFonts'),result={};
  const east=safeFont(attr(font,'eastAsia')||theme[attr(font,'eastAsiaTheme')]);
  const latin=safeFont(attr(font,'ascii')||attr(font,'hAnsi')||theme[attr(font,'asciiTheme')]);
  const size=number(child(root,'sz'))/2,b=child(root,'b');
  if (east) result.font=east;
  if (latin) result.latin=latin;
  if (Number.isFinite(size)) result.size=size;
  if (b) result.bold=!['0','off','false'].includes(attr(b));
  return result;
}
function readPara(root) {
  const p={},space=child(root,'spacing'),line=number(space,'line'),ind=child(root,'ind');
  if (line>0) {
    if (['exact','atLeast'].includes(attr(space,'lineRule'))) p.exact=line/20;
    else {p.leading=round(line/240);p.exact=0;}
  }
  for (const k of ['before','after']) {
    const value=number(space,k);
    if (Number.isFinite(value)) p[k]=value/20;
  }
  const first=number(ind,'firstLineChars'),twips=number(ind,'firstLine');
  if (Number.isFinite(first)) p.indent=first/100;
  else if (Number.isFinite(twips)) p.indentTwips=twips;
  const align=attr(child(root,'jc'));
  if (['center','left','both','right'].includes(align)) p.align=align;
  return p;
}
function styleRole(s) {
  const title=attr(child(s,'name'))||'';
  const n=number(child(child(s,'pPr'),'outlineLvl'));
  for (const label of [title,attr(s,'styleId')||'']) {
    if (/^(title|文档标题|标题|论文题目|主标题)$/i.test(label)) return 'title';
    if (/^(normal|正文|body\s*text|普通)$/i.test(label)) return 'body';
    const m=/^(?:heading|标题)\s*([123])$/i.exec(label);
    if (m) return 'heading'+m[1];
  }
  if (n>=0 && n<3) return 'heading'+(n+1);
  if (attr(s,'default')==='1') return 'body';
}
function mainRun(p) {
  let best=0,r;
  for (const node of children(p,'r')) {
    const length=child(node,'t')?.textContent.trim().length||0;
    if (length>best) {best=length;r=node;}
  }
  return child(r,'rPr');
}
export function readSample(bytes,base) {
  const parts=sampleParts(bytes);
  const doc=xml(parts['word/document.xml']),body=child(doc,'body');
  if (!body || doc.localName!=='document') throw Error('未识别到有效的 Word 文稿。');
  const styles=xml(parts['word/styles.xml']),theme=family(xml(parts['word/theme/theme1.xml']));
  const config=normalizePublication(base),found=[],warnings=[];
  const sections=find(body,'sectPr');
  if (sections.length>1) warnings.push('包含多节，仅取最后一节的纸张与页边距');
  const section=sections.at(-1);
  const size=child(section,'pgSz'),mg=child(section,'pgMar');
  if (size) {
    const w=mm(number(size,'w')),h=mm(number(size,'h'));
    const match=Object.entries(pageSizes).find(([,dims])=>Math.abs(dims[0]-w)<1 && Math.abs(dims[1]-h)<1);
    if (match) {config.paper=match[0];found.push('纸张');}
    else warnings.push('暂不支持这款纸张或横版，沿用当前纸张');
  }
  if (mg) {
    const margins=['top','right','bottom','left'].map(key=>mm(number(mg,key)));
    if (margins.every(n=>n>=8 && n<=44)) {config.margins=margins;found.push('页边距');}
    else warnings.push('页边距超出 8 至 44 毫米，沿用当前值');
  }
  const all=new Map(),role=new Map(),samples=new Map(),labels={body:'正文',title:'题目',heading1:'一级标题',heading2:'二级标题',heading3:'三级标题'};
  const defaults=child(styles,'docDefaults');
  const fallback={...readRun(child(child(defaults,'rPrDefault'),'rPr'),theme),...readPara(child(child(defaults,'pPrDefault'),'pPr'))};
  for (const s of children(styles,'style')) {
    if (attr(s,'type')!=='paragraph') continue;
    const id=attr(s,'styleId'),key=styleRole(s);
    if (!id) continue;
    all.set(id,s);
    if (key && !role.has(key)) role.set(key,id);
  }
  function properties(id,seen=new Set()) {
    const s=all.get(id);
    if (!s || seen.size>16 || seen.has(id)) return fallback;
    seen.add(id);
    return {...properties(attr(child(s,'basedOn')),seen),...readPara(child(s,'pPr')),...readRun(child(s,'rPr'),theme)};
  }
  // Prefer formatting actually used in the sample over built-in but unused
  // defaults. For body text choose the most frequent set across real paragraphs.
  for (const p of children(body,'p').slice(0,800)) {
    const runs=children(p,'r');
    if (!runs.some(r=>child(r,'t')?.textContent.trim())) continue;
    const para=child(p,'pPr'),id=attr(child(para,'pStyle'))||role.get('body');
    const node=all.get(id);
    let key=styleRole(node)||'body';
    const direct={...readPara(para),...readRun(mainRun(p),theme)};
    const props={...properties(id),...direct};
    if (key==='body' && props.align==='center' && props.size>=16 && !samples.has('title')) key='title';
    if (!samples.has(key)) samples.set(key,new Map());
    const group=samples.get(key),token=JSON.stringify(props);
    group.set(token,(group.get(token)||0)+1);
  }
  for (const key of Object.keys(labels)) {
    const group=samples.get(key);
    const entry=group?JSON.parse([...group].sort((a,b)=>b[1]-a[1])[0][0]):role.has(key)?properties(role.get(key)):null;
    if (!entry || !Object.keys(entry).length) continue;
    if (entry.indentTwips!=null) entry.indent=round(entry.indentTwips/20/(entry.size||config[key].size));
    delete entry.indentTwips;
    const candidate=normalizePublication({...config,[key]:{...config[key],...entry}})[key];
    if (Object.keys(entry).some(k=>candidate[k]!==entry[k])) warnings.push(labels[key]+'部分参数超出支持范围');
    config[key]=candidate;
    found.push(labels[key]);
  }
  if (!found.length) throw Error('没有识别到可用的纸张、页边距或正文样式。请选择其他样稿。');
  if (!found.includes('正文')) warnings.push('未识别正文样式，保留当前正文设置');
  if (!found.includes('一级标题')) warnings.push('未识别标题样式，保留当前标题设置');
  return {config,found,warnings};
}
