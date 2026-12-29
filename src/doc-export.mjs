import {resolveReferences,referenceAt} from './equations.mjs';
import {imageInfo,imageUrl,localImagePrefix} from './render.mjs';
import {parseTable} from './model.mjs';

// Rasterize local SVGs only in the exported Word/ODT copy for readers without SVG support.
export async function png(src) {
  const image=new Image();
  image.src=src;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw Error('图像尺寸不可用。');
  const scale=Math.min(2,3200/image.naturalWidth,3200/image.naturalHeight);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/png');
}
export async function embedGraph(svg) {
  const copy=svg.cloneNode(true);
  const view=copy.getAttribute('viewBox')?.trim().split(/\s+/).map(Number);
  if (view?.length===4) {
    copy.setAttribute('width',String(Math.ceil(view[2])));
    copy.setAttribute('height',String(Math.ceil(view[3])));
  }
  const data=new XMLSerializer().serializeToString(copy);
  const blob=new Blob([data],{type:'image/svg+xml'});
  const url=URL.createObjectURL(blob);
  try {return await png(url);} finally {URL.revokeObjectURL(url);}
}

export async function convertMarkdown(raw,model,root,{type,settings,inlineImage}) {
  const changes=[];
  const graphs=[...root.querySelectorAll('.diagram')];
  let graphIndex=0;
  const equations=new Map(model.equations.map(e=>[e.from,e]));
  const office=type==='docx'||type==='odt';
  model.tree.iterate({enter(n){
    const {name,from,to}=n;
    const get=()=>raw.slice(from,to);
    const add=transform=>changes.push({from,to,transform});
    if (name==='FencedCode') {
      if (type!=='tex' && /^(?:`{3,}|~{3,})\s*mermaid(?:\s|$)/i.test(get())) {
        const svg=graphs[graphIndex++]?.querySelector('svg');
        if (svg) add(async()=> '![]('+await embedGraph(svg)+'){width=88%}');
      }
      return false;
    }
    if (name==='Image') {
      const info=imageInfo(get());
      if (!info || type==='tex') return false;
      const url=imageUrl(info.src);
      if (!url?.startsWith(localImagePrefix)) return false;
      add(async()=>{
        let data=await inlineImage(url);
        const svg=data.startsWith('data:image/svg+xml');
        if (office && svg) data=await png(data);
        return '!['+info.alt.replaceAll(']','\\]')+']('+data+')'+(office && svg?'{width=90%}':'');
      });
      return false;
    }
    if (name==='SimpleTable') {
      const {columns}=parseTable(get());
      add(()=>'|'+Array(columns).fill(' ').join('|')+'|\n'+get());
      return false;
    }
    if (name==='ContentsBlock') {
      add(()=>model.headings.map(h=>'    '.repeat(h.depth)+'- ['+h.title.replaceAll(']','\\]')+'](#'+h.id+')').join('\n'));
      return false;
    }
    if (name==='FormulaBlock' && type!=='tex') {
      const eq=equations.get(from);
      if (eq && !eq.skip) add(()=>{
        const show=settings.numberEquations || eq.explicit || eq.label;
        const value=resolveReferences(eq.value,model.labels);
        const tag=show?'\\qquad \\text{'+eq.printed.replaceAll('_','\\_')+'}':'';
        return '$$\n'+value+tag+'\n$$';
      });
      return false;
    }
    if (name==='EquationRef' && type!=='tex') {
      const ref=referenceAt(get(),0,model.labels);
      if (ref?.href) add(()=>ref.text);
      return false;
    }
    if (name==='Formula' && type!=='tex' && get().includes('ref{')) {
      add(()=>resolveReferences(get(),model.labels));
      return false;
    }
    if (['InlineCode','CodeBlock','FrontMatter','HTMLBlock'].includes(name)) return false;
  }});
  let cursor=0;
  const parts=[];
  for (const {from,to,transform} of changes) {
    if (from<cursor) continue;
    parts.push(raw.slice(cursor,from));
    try {parts.push(await transform());}
    catch {parts.push(raw.slice(from,to));}
    cursor=to;
  }
  parts.push(raw.slice(cursor));
  return parts.join('');
}
