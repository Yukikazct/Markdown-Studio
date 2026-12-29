import {analyze,escapeHtml as esc} from './model.mjs';
import {renderMarkdown,enhance,localImagePrefix} from './render.mjs';
import {review,deliveryText} from './review.mjs';
import {classify,keepShortParagraphs,publicationCss,defaultPublication,suggestedBase} from './publication.mjs';
import {makeWord,base64,mathObject} from './word.mjs';
import {inlineImage,styleText} from './output.mjs';
import {notice,request} from './ui.mjs';

function issueAt(checks,node,code,message,severity='error') {
  const hint=node.closest('[data-line]')?.dataset.line;
  const line=Number(hint)||1;
  const from=checks.locations.at(line);
  checks.add(code,message,from,Math.min(from+72,checks.locations.end(line)),severity);
}
export async function prepare(text,valid=()=>true) {
  const model=analyze(text),checks=review(text,model),template=document.createElement('template');
  const copy=deliveryText(text,model);
  template.innerHTML=renderMarkdown(copy,copy===text?model:analyze(copy));
  const root=document.createElement('article');
  root.className='prose';
  // Strip remote URLs before moving anything into a live document. A hand-in
  // must also work in a classroom with no network connection.
  for (const img of template.content.querySelectorAll('img')) {
    const raw=img.getAttribute('src')||'';
    if (!raw.startsWith(localImagePrefix) && !raw.startsWith('data:image/')) {
      const note=document.createElement('span');
      note.className='image-note';note.textContent=img.alt||'远程图片';
      if (img.dataset.line) note.dataset.line=img.dataset.line;
      img.replaceWith(note);
    }
  }
  root.append(template.content);
  for (const note of root.querySelectorAll('.image-note'))
    issueAt(checks,note,'remoteImage','图片未嵌入，请保存为本地图片后插入');
  const images=[...root.querySelectorAll('img')];
  let bytes=0;
  for (const img of images) {
    if (!valid()) return;
    try {
      const src=await inlineImage(img.src);
      bytes+=src.length;
      if (bytes>88*1024*1024) throw Error('图片总大小超过 64 MB');
      img.src=src;
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw Error();
    } catch {
      issueAt(checks,img,'missingImage',(bytes>88*1024*1024?'图片总体积过大，请先压缩':'图片不存在或无法读取')+
        (img.alt?'（'+img.alt.slice(0,32)+'）':''));
      const note=document.createElement('span');
      note.className='image-note';note.textContent=img.alt||'图片未找到';img.replaceWith(note);
    }
  }
  await enhance(root,valid,true);
  if (!valid()) return;
  let editable=0;
  for (const tex of root.querySelectorAll('.tex[data-tex]')) {
    if (tex.classList.contains('math-error')) issueAt(checks,tex,'mathError','公式语法无法识别，导出时将保留原文');
    else if (mathObject(tex)) editable++;
    else issueAt(checks,tex,'mathFallback',tex.querySelector('svg')?'此公式在 Word 中将保留为图片':'此公式在 Word 中将保留为原文','warning');
  }
  for (const graph of root.querySelectorAll('.diagram-error')) issueAt(checks,graph,'diagram','图表语法无法识别，请检查源代码');
  for (const row of root.querySelectorAll('tr')) {
    if (row.cells.length>63) issueAt(checks,row,'wideTable','表格超过 Word 支持的 63 列，请拆分');
  }
  checks.issues.sort((a,b)=>Number(a.severity==='warning')-Number(b.severity==='warning') || a.from-b.from);
  return {root:classify(root),checks,editable,images:root.querySelectorAll('img,.diagram svg').length};
}

function printDocument(root,format,name) {
  const copy=root.cloneNode(true);
  for (const el of copy.querySelectorAll('[data-line],[data-tex],[data-graph],[data-rendered]'))
    for (const key of ['line','endLine','tex','graph','rendered']) delete el.dataset[key];
  for (const link of copy.querySelectorAll('a[href]'))
    if (!/^(https?:\/\/|mailto:|#)/i.test(link.getAttribute('href'))) link.removeAttribute('href');
  const math=copy.querySelector('.katex')?styleText('katex.min.css'):'';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:; base-uri \'none\'">'+
    '<title>'+esc(name)+'</title><style>'+math+styleText('article.css')+'\n*{box-sizing:border-box}'+publicationCss(format,true)+
    '</style></head><body class="cjk">'+copy.outerHTML+'</body></html>';
}
export async function deliver(doc,prepared,format,type,name) {
  const {root}=prepared;
  keepShortParagraphs(root,format);
  const data={id:doc.id,type,paper:format.paper,name,printLayout:true};
  let result;
  if (type==='docx'||type==='zip') {
    result=await makeWord(root,format);
    data.body64=base64(result.bytes);
  }
  if (type==='pdf'||type==='zip') data.html=printDocument(root,format,name);
  const saved=await request('export',data);
  return saved?{...saved,warnings:result?.warnings||[],equations:result?.equations||0}:null;
}
export async function quickDelivery(doc,text,prefs,type,inspect,active) {
  notice('正在准备导出…',20000);
  const prepared=await prepare(text,active);
  if (!prepared || !active()) return notice('内容已改变，请重新导出');
  const name=suggestedBase(doc,text);
  if (prepared.checks.issues.some(issue=>issue.severity==='error'||(issue.code==='mathFallback' && type==='docx'))) {
    notice('导出前请先核对文稿',2000);
    return inspect(prepared);
  }
  const result=await deliver(doc,prepared,defaultPublication(text,prefs),type,name);
  if (!result) notice('已取消导出');
  else notice((result.warnings.length?result.warnings.join('，')+'。':'')+'已导出 '+result.file.split('/').pop(),4200);
}
