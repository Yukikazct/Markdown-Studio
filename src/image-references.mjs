import {analyze} from './model.mjs';

// Return source spans, never file objects. The main process reads the URL from
// the matching document snapshot and checks every source and destination path.
const labelKey=s=>s.slice(1,-1).trim().replace(/\s+/g,' ').toUpperCase();
const relative=s=>s && !/^(?:[a-z][a-z0-9+.-]*:|[\\/#?])/i.test(s);
const ignored=new Set(['FencedCode','CodeBlock','InlineCode','Formula','FormulaBlock','FrontMatter','CommentBlock']);
const tagPattern=/<!--[\s\S]*?-->|<\/?[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const attributes=/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gd;
export function imageReferences(text,model) {
  if (!/!\[|<img\b/i.test(text)) return [];
  const references=[],definitions=new Map(),images=new Map(),links=new Set();
  let skipTag='';
  const span=(from,to,html=false)=>{
    if (!html && text[from]==='<' && text[to-1]==='>') {from++;to--;}
    const raw=text.slice(from,to);
    if (relative(raw)) return {from,to,raw,html};
  };
  function inspectHtml(raw,base) {
    for(const m of raw.matchAll(tagPattern)){
      const tag=m[0];
      if(tag.startsWith('<!--'))continue;
      const name=tag.match(/^<\/?([\w:-]+)/)[1].toLowerCase();
      if (skipTag) {
        if(name===skipTag && tag.startsWith('</')) skipTag='';
        continue;
      }
      if (tag.startsWith('</')) continue;
      if (['code','pre','script','style','textarea','template'].includes(name)) {skipTag=name;continue;}
      if (name!=='img')continue;
      for(const a of tag.matchAll(attributes)){
        if(a[1].toLowerCase()!=='src')continue;
        const bounds=a.indices[2]||a.indices[3]||a.indices[4];
        if (bounds) {
          const start=base+m.index;
          const ref=span(start+bounds[0],start+bounds[1],true);
          if(ref)references.push(ref);
        }
        break;
      }
    }
  }
  function walk(tree,base=0){
    tree.iterate({enter(n){
      const {name,node}=n,from=base+n.from,to=base+n.to;
      if (ignored.has(name)) return false;
      if (name==='HTMLBlock'||name==='HTMLTag') {
        inspectHtml(text.slice(from,to),from);
        return false;
      }
      if(skipTag)return false;
      if (name==='SimpleTable') {
        // Headerless tables are a single custom Lezer node.
        const offset=text.indexOf('\n',from)+1;
        if(offset>from && offset<to)walk(analyze(text.slice(offset,to)).tree,offset);
        return false;
      }
      if (!['Image','LinkReference','Link'].includes(name))return;
      const url=node.getChild('URL'),label=node.getChild('LinkLabel');
      const get=child=>text.slice(base+child.from,base+child.to);
      const ref=url && span(base+url.from,base+url.to);
      if(name==='LinkReference'){
        if (!label)return false;
        const key=labelKey(get(label)),title=node.getChild('LinkTitle');
        if(!definitions.has(key))definitions.set(key,ref && {...ref,title:title?get(title):''});
        return false;
      }
      if(url){
        if(name==='Image' && ref)references.push(ref);
        return name==='Image'?false:undefined;
      }
      const suffix=label?base+label.from:to;
      const key=labelKey(label && get(label)!=='[]'?get(label):text.slice(from+Number(name==='Image'),suffix));
      if(name==='Link'){links.add(key);return;}
      if(!images.has(key))images.set(key,[]);
      images.get(key).push({from:suffix,to});
      return false;
    }});
  }
  walk((model||analyze(text)).tree);
  for(const [key,uses] of images) {
    const ref=definitions.get(key);
    if(ref)references.push(links.has(key)?{...ref,uses}:ref);
  }
  return references.sort((a,b)=>a.from-b.from);
}
