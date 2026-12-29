import {convertMarkdown} from './doc-export.mjs';
import {renderMarkdown,enhance,localImagePrefix} from './render.mjs';
import {escapeHtml as esc,analyze} from './model.mjs';
import {request,notice} from './ui.mjs';

export function inlineImage(src) {
  if (!src.startsWith(localImagePrefix)) return Promise.resolve(src);
  return fetch(src).then(r=>{if(!r.ok)throw Error('图像未找到。');return r.blob();})
    .then(blob=>new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;
      reader.readAsDataURL(blob);
    }));
}
export function styleText(name) {
  const sheet=[...document.styleSheets].find(x=>x.href?.endsWith('/'+name));
  return sheet ? [...sheet.cssRules].map(rule=>rule.cssText).join('\n'):'';
}
export async function output(doc,raw,type,options) {
  notice('正在准备导出…',20000);
  const root=document.createElement('article');
  root.className='prose';
  const info=analyze(raw);
  root.innerHTML=renderMarkdown(raw,info);
  await enhance(root,()=>true,true);
  const tasks=[];
  let missing=0;
  for (const img of root.querySelectorAll('img')) {
    tasks.push(inlineImage(img.src).then(src=>{img.src=src;}).catch(()=>{missing++;img.replaceWith(img.alt||'图像未找到');}));
  }
  await Promise.all(tasks);
  for (const el of root.querySelectorAll('[data-line],[data-tex],[data-graph],[data-rendered]')) {
    for(const key of ['line','endLine','tex','graph','rendered']) delete el.dataset[key];
  }
  const katex=root.querySelector('.katex')?styleText('katex.min.css'):'';
  const css=styleText('article.css')+
    '\n*{box-sizing:border-box} body{margin:0 auto;padding:48px 38px 76px;background:#fff}'+
    '\n:root{--font-size:'+Number(options.size)+'px;--measure:'+Number(options.width)+'px;--leading:'+Number(options.leading)+'}';
  const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: https: http:; style-src \'unsafe-inline\'; font-src data:; base-uri \'none\'">'+
    '<meta name="referrer" content="no-referrer"><title>'+esc(doc.name)+'</title><style>'+katex+css+'</style></head><body class="'+(options.cjk?'cjk':'')+'">'+root.outerHTML+'</body></html>';
  const markdown=['docx','epub','odt','tex'].includes(type)?await convertMarkdown(raw,info,root,{type,settings:options,inlineImage}):raw;
  for(const tex of root.querySelectorAll('.tex')) tex.textContent=tex.title||tex.textContent;
  for(const el of root.querySelectorAll('.lang-label,style,script')) el.remove();
  for(const img of root.querySelectorAll('img')) img.replaceWith(img.alt||'');
  for(const check of root.querySelectorAll('input[type=checkbox]')) check.replaceWith(check.checked?'[x]':'[ ]');
  for(const br of root.querySelectorAll('br')) br.replaceWith('\n');
  for(const diagram of root.querySelectorAll('.diagram')) {
    const labels=[...diagram.querySelectorAll('text')].map(el=>el.textContent.trim()).filter(Boolean);
    if (labels.length) diagram.textContent=labels.join(' · ');
  }
  for(const row of root.querySelectorAll('tr')) {
    row.textContent=[...row.cells].map(cell=>cell.textContent.replaceAll('\n',' / ').trim()).join('\t');
  }
  for (const el of root.querySelectorAll('.toc a')) {
    const depth=Number(el.className.match(/toc-depth-(\d+)/)?.[1] || 0);
    el.prepend('  '.repeat(Math.min(6,depth))); el.append('\n');
  }
  for(const block of root.querySelectorAll('p,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,.diagram,.toc,.math-block')) block.append('\n');
  const text=root.textContent.replace(/\n\n\n+/g,'\n\n').trimEnd()+'\n';
  const result=await request('export',{html,markdown,type,paper:options.paper,text});
  if (!result) notice('已取消导出');
  else if (result.file) notice((missing?'有 '+missing+' 张本地图像未能加载。':'')+'已导出 '+result.file.split('/').pop(),4000);
  else notice('打印任务已处理');
}
