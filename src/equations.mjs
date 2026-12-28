// Map simple, single-equation LaTeX labels without touching the document's bytes.
const simpleLabel=/\\label\{([\p{L}\p{N}_.:+/-]+)\}/u;
const simpleTag=/\\tag(\*?)\{([\p{L}\p{N}_.:+/-]+)\}/u;
const reference=/\\(eqref|ref)\{([\p{L}\p{N}_.:+/-]+)\}/gu;
export function describe(tex,number,from) {
  const label=simpleLabel.exec(tex)?.[1]||'';
  const tag=simpleTag.exec(tex);
  const multiple=/\\(?:label|tag)\*?\{.*?\\(?:label|tag)\*?\{/.test(tex.replaceAll('\n',' ')) &&
    ((tex.match(/\\label\{/g)||[]).length>1 || (tex.match(/\\tag\*?\{/g)||[]).length>1);
  const name=tag?.[2] || String(number);
  const value=multiple?tex:tex.replace(simpleLabel,'').replace(simpleTag,'').trim();
  return {value,label:multiple?'':label,explicit:!!tag && !multiple,tag:name,
    printed:tag?.[1]?name:'('+name+')',id:'studio-eq-'+number,from,
    skip:multiple || /\\(?:notag|nonumber|tag\*?\{)/.test(value)};
}

export function referenceAt(text,pos,labels) {
  if (text.charCodeAt(pos)!==92 || !/^\\(?:eqref|ref)\{/.test(text.slice(pos,pos+8))) return null;
  reference.lastIndex=pos;
  const ref=reference.exec(text);
  if (!ref || ref.index!==pos) return null;
  const equation=labels?.get(ref[2]);
  return {raw:ref[0],key:ref[2],label:equation?.tag,href:equation?'#'+equation.id:null,
    text:!equation?ref[0]:ref[1]==='eqref'?'('+equation.tag+')':equation.tag};
}
export function resolveReferences(tex,labels) {
  if (!labels?.size || !tex.includes('ref{')) return tex;
  return tex.replace(reference,(full,kind,key)=>{
    const entry=labels.get(key);
    if (!entry) return full;
    const name=entry.tag.replaceAll('_','\\_');
    return kind==='eqref'?'\\text{('+name+')}':'\\text{'+name+'}';
  });
}
