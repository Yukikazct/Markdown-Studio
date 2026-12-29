import {referenceAt,resolveReferences} from './equations.mjs';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import mark from 'markdown-it-mark';
import ins from 'markdown-it-ins';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import deflist from 'markdown-it-deflist';
import {full as emoji} from 'markdown-it-emoji';
import hljs from 'highlight.js/lib/common';
import DOMPurify from 'dompurify';
import katex from 'katex';
import {analyze,escapeHtml as esc,contentsHtml,inlineFormula,formulaBlock,completeBlock,blockTeX,isToc,noHeader,parseTable} from './model.mjs';

const settings={id:'',remote:false,dark:false,engine:'mathjax'};
export function configureRenderer(options) { Object.assign(settings,options); }
const md=new MarkdownIt({html:true,breaks:true,linkify:true,typographer:false})
  .use(footnote).use(mark).use(ins).use(sub).use(sup).use(deflist).use(emoji,{shortcuts:{}});
const mathHTML=(tex,display)=>'<span class="tex'+(display?' tex-block':'')+'" data-tex="'+esc(tex)+'">'+esc(tex)+'</span>';
const lineAt=(s,i)=>s.src.slice(s.bMarks[i]+s.tShift[i],s.eMarks[i]);

md.inline.ruler.before('escape','math',(state,silent)=>{
  const ch=state.src[state.pos];
  if (ch!=='$' && ch!=='\\') return false;
  const ref=referenceAt(state.src,state.pos,state.env?.labels);
  if (ref?.href) {
    if (!silent) {
      const token=state.push('equation_ref','a',0);token.meta=ref;
    }
    state.pos+=ref.raw.length;
    return true;
  }
  const m=inlineFormula(state.src,state.pos);
  if (!m || m.end>state.posMax) return false;
  if (!silent) {
    const token=state.push('formula','span',0);
    token.content=m.tex;
    token.meta=m.display;
  }
  state.pos=m.end;
  return true;
});
md.renderer.rules.equation_ref=(tokens,i)=>{
  const ref=tokens[i].meta;
  return '<a class="eq-link" href="'+esc(ref.href)+'">'+esc(ref.text)+'</a>';
};
md.renderer.rules.formula=(tokens,i,options,env)=>mathHTML(resolveReferences(tokens[i].content,env.labels),tokens[i].meta);
export function equationHTML(equation,labels) {
  const show=!equation.skip && (settings.numberEquations || equation.label || equation.explicit);
  const content=mathHTML(resolveReferences(equation.value,labels),true);
  return '<div class="math-block'+(show?' numbered':'')+'" id="'+equation.id+'">'+content+
    (show?'<span class="eq-number">'+esc(equation.printed)+'</span>':'')+'</div>';
}
md.block.ruler.before('fence','studio_block',(s,i,end,silent)=>{
  if (s.sCount[i]-s.blkIndent>=4) return false;
  const line=lineAt(s,i), next=i+1<end?lineAt(s,i+1):'';
  let kind, j=i;
  const formula=formulaBlock(line);
  if (isToc(line)) kind='contents';
  else if (formula && completeBlock(s.src,s.bMarks[i]+s.tShift[i],line)) {
    kind='equation';
    if (blockTeX(line)===null) {
      j++;
      while (j<end && !lineAt(s,j).trimEnd().endsWith(formula.close)) j++;
      if (j>=end) return false;
    }
  } else if (noHeader(line,next)) {
    kind='simple_table';
    while (j+1<end && /^\s*\|/.test(lineAt(s,j+1))) j++;
  } else if (i===0 && /^---\s*$/.test(line) && /^[\w\u3400-\u9fff ._-]+:/.test(next)) {
    kind='metadata';
    j++;
    while (j<end && !/^(---|\.\.\.)\s*$/.test(lineAt(s,j))) j++;
    if (j===end) return false;
  } else return false;
  if (silent) return true;
  const t=s.push(kind,'div',0);
  t.map=[i,j+1];
  if (kind==='equation') t.meta={from:s.bMarks[i]};
  t.block=true;
  t.content=s.getLines(i,j+1,s.blkIndent,false);
  s.line=j+1;
  return true;
},{alt:['paragraph','reference','blockquote','list']});
const sourceAttrs=t=>' data-line="'+(t.map[0]+1)+'" data-end-line="'+t.map[1]+'"';
md.renderer.rules.contents=(t,i,_opts,env)=>contentsHtml(env.headings||[]).replace('<nav','<nav'+sourceAttrs(t[i]));
md.renderer.rules.code_block=(t,i)=>'<pre'+sourceAttrs(t[i])+'><code>'+esc(t[i].content)+'</code></pre>\n';
md.renderer.rules.html_block=(t,i)=>t[i].content.replace(/^(\s*<[a-z][\w-]*)(?=[\s>])/i,'$1'+sourceAttrs(t[i]));
md.renderer.rules.equation=(t,i,_opts,env)=>{
  // A quote or list can contain math that has no top-level document entry.
  // Match by its own source offset to avoid shifting every following equation.
  const eq=env.equations?.get(t[i].meta.from);
  const tex=blockTeX(t[i].content)??t[i].content;
  const html=eq?equationHTML(eq,env.labels):mathHTML(resolveReferences(tex,env.labels),true);
  return '<div'+sourceAttrs(t[i])+'>'+html+'</div>\n';
};
md.renderer.rules.metadata=(t,i)=>'<pre class="metadata"'+sourceAttrs(t[i])+'>'+esc(t[i].content)+'</pre>\n';
md.renderer.rules.simple_table=(t,i)=>{
  const {rows,align}=parseTable(t[i].content);
  return '<table'+sourceAttrs(t[i])+'><tbody>'+rows.slice(1).map((row,j)=>'<tr data-line="'+(t[i].map[0]+j+2)+'">'+row.map((val,c)=>
    '<td align="'+align[c]+'">'+md.renderInline(val)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
};
md.core.ruler.after('inline','studio_tokens',s=>{
  const tokens=s.tokens, headings=s.env.headings||[];
  let h=0;
  tokens.forEach((t,i)=>{
    if (t.type==='heading_open') {
      const entry=headings[h++];
      if (entry) t.attrSet('id',entry.id);
    }
    if (t.map && t.type!=='inline' && t.nesting!==-1 && !/^(thead|tbody)_open$/.test(t.type)) {
      t.attrSet('data-line',String(t.map[0]+1));
      t.attrSet('data-end-line',String(t.map[1]));
    }
    if (t.map && t.type==='inline' && t.children) {
      let line=t.map[0]+1;
      for (const child of t.children) {
        if (child.type==='image') child.attrSet('data-line',String(line));
        if (child.type==='softbreak' || child.type==='hardbreak') line++;
      }
    }
    if (t.type==='th_open'||t.type==='td_open') {
      const align=t.attrGet('style')?.match(/text-align:\s*(left|center|right)/);
      if (align) t.attrSet('align',align[1]);
    }
    if (t.type==='inline' && tokens[i-2]?.type==='list_item_open' && t.children?.[0]?.type==='text') {
      const task=/^\[([ xX])\]([ \t]+|$)/.exec(t.children[0].content);
      if (!task) return;
      tokens[i-2].attrJoin('class','task-item');
      t.children[0].content=t.children[0].content.slice(task[0].length);
      const checkbox=new s.Token('html_inline','',0);
      checkbox.content='<input type="checkbox" disabled'+(task[1]!==' '?' checked':'')+'> ';
      t.children.unshift(checkbox);
    }
  });
});
export function codeHtml(source,lang='') {
  const language=lang.trim().split(/\s/)[0].toLowerCase();
  if (language==='mermaid') return '<div class="diagram"><pre>'+esc(source)+'</pre></div>';
  let value=esc(source);
  if (language && source.length<250000 && hljs.getLanguage(language)) {
    try { value=hljs.highlight(source,{language,ignoreIllegals:true}).value; } catch {}
  }
  return '<pre class="hljs"><code>'+value+'</code>'+(language?'<span class="lang-label">'+esc(language)+'</span>':'')+'</pre>';
}
md.renderer.rules.fence=(t,i)=>'<div class="code-block"'+sourceAttrs(t[i])+'>'+codeHtml(t[i].content.replace(/\n$/,''),t[i].info)+'</div>\n';

// The Windows host serves private images under an intercepted, same-origin URL.
export const localImagePrefix=globalThis.markdownStudio?.imagePrefix || 'studio-image://';
export function imageUrl(src) {
  if (!src) return '';
  if (/^data:image\/(?:jpeg|png|gif|webp|svg\+xml|avif|bmp|tiff|x-icon);base64,/i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) return settings.remote?src:'';
  if (/^[a-z0-9+.-]+:/i.test(src) && !/^file:\/\//i.test(src)) return '';
  return localImagePrefix+settings.id+'/image?path='+encodeURIComponent(src);
}
export function sanitize(raw) {
  const safe=DOMPurify.sanitize(raw,{
    USE_PROFILES:{html:true},FORBID_TAGS:['style','script','form','textarea','button','audio','video','iframe','object','embed','base','meta','link','source','picture','template','select','option'],
    FORBID_ATTR:['style','srcset','autofocus','formaction','ping','contenteditable','tabindex','accesskey','name','autoplay','target','is'],
    ALLOW_DATA_ATTR:false, ADD_ATTR:['data-tex','data-graph','data-line','data-end-line']
  });
  const template=document.createElement('template');
  template.innerHTML=safe;
  for (const img of template.content.querySelectorAll('img')) {
    const src=img.getAttribute('src') || '';
    const url=imageUrl(src);
    if (url) { img.src=url; img.referrerPolicy='no-referrer'; }
    else {
      const label=document.createElement('span');
      label.className='image-note';
      if (img.dataset.line) label.dataset.line=img.dataset.line;
      label.textContent='图像 · '+(img.alt||'未载入');
      label.title='可以在偏好设置中启用远程图像';
      img.replaceWith(label);
    }
  }
  for (const input of template.content.querySelectorAll('input')) {
    if (input.type!=='checkbox') input.remove();
    else input.disabled=true;
  }
  return template.innerHTML;
}
export function renderMarkdown(text,model) {
  const {headings,equations,labels}=model || analyze(text);
  return sanitize(md.render(text,{headings,equations:new Map(equations.map(eq=>[eq.from,eq])),labels}));
}
export const inlineHTML = s => sanitize(md.renderInline(s));
export const emojiText = s => md.renderInline(s).replace(/<[^>]+>/g,'');
export function imageInfo(s) {
  const token=md.parseInline(s,{})[0]?.children?.find(t=>t.type==='image');
  return token ? {src:token.attrGet('src'),title:token.attrGet('title'),alt:token.content} : null;
}

const scripts=new Map();
function script(filename) {
  if (!scripts.has(filename)) scripts.set(filename,new Promise((resolve,reject)=>{
    const node=document.createElement('script');
    node.onload=resolve;
    node.onerror=()=>reject(Error('本地组件未能加载'));
    node.src='build/'+filename;
    document.head.append(node);
  }));
  return scripts.get(filename);
}
let mjReady;
function mathReady() {
  if (mjReady) return mjReady;
  window.MathJax={
    startup:{typeset:false}, options:{enableMenu:false,enableAssistiveMml:false},
    tex:{packages:['base','ams','boldsymbol','braket','cancel','cases','color','configmacros','enclose',
      'extpfeil','mathtools','mhchem','newcommand','noerrors','noundefined','physics','textmacros','unicode','verb'],
      maxBuffer:32768,maxMacros:1500},
    svg:{fontCache:'none'}
  };
  mjReady=script('mathjax.js').then(()=>window.MathJax.startup.promise);
  return mjReady;
}
const formulas=new Map();
async function typeset(node,valid) {
  if (node.dataset.rendered) return;
  const tex=node.dataset.tex || '', display=node.classList.contains('tex-block');
  const engine=settings.engine,key=engine+display+tex;
  node.dataset.rendered='1';
  node.title=tex;
  try {
    if (formulas.has(key)) node.innerHTML=formulas.get(key);
    else {
      if (engine!=='katex') await mathReady();
      if (!valid(node))return;
      if (engine==='katex') throw Error('KaTeX');
      const result=window.MathJax.tex2svg(tex,{display,em:16,ex:8,containerWidth:900});
      if (result.querySelector('merror,[data-mjx-error]')) throw Error('LaTeX');
      node.replaceChildren(result);
      formulas.set(key,node.innerHTML);
      if (formulas.size>260) formulas.delete(formulas.keys().next().value);
    }
  } catch {
    if (!valid(node))return;
    try {
      katex.render(tex,node,{displayMode:display,throwOnError:true,trust:false,strict:'ignore'});
      formulas.set(key,node.innerHTML);
      if (formulas.size>260) formulas.delete(formulas.keys().next().value);
    }
    catch { node.textContent=tex;node.classList.add('math-error');node.title='请检查公式语法'; }
  }
}
let sequence=0,graphTheme,graphQueue=Promise.resolve();
const graphs=new Map();
function graphCopy(markup,id) {
  const template=document.createElement('template');
  template.innerHTML=markup;
  const ids=new Map();
  for(const item of template.content.querySelectorAll('[id]')){
    const unique=id+'-'+ids.size;
    ids.set(item.id,unique);item.id=unique;
  }
  // Mermaid uses IDs in marker references, embedded CSS and accessibility labels.
  const references=s=>s.replace(/#([\w-]+)/g,(all,key)=>ids.has(key)?'#'+ids.get(key):all);
  for(const item of template.content.querySelectorAll('*')){
    for(const attr of [...item.attributes]){
      if (attr.value.includes('#'))item.setAttribute(attr.name,references(attr.value));
      if (/^aria-(labelledby|describedby)$/.test(attr.name))
        item.setAttribute(attr.name,attr.value.split(' ').map(key=>ids.get(key)||key).join(' '));
    }
    if(item.localName==='style')item.textContent=references(item.textContent);
  }
  return template.content;
}
async function drawGraph(node,valid,light=false) {
  const pre=node.querySelector('pre');
  if (node.dataset.rendered || !pre) return;
  node.dataset.rendered='1';
  const graph=pre.textContent,theme=settings.dark && !light?'dark':'neutral',key=theme+'\n'+graph;
  const id='studio-graph-'+(++sequence);
  try {
    const task=graphQueue.then(async()=>{
      if(!valid(node))return;
      if(graphs.has(key))return graphs.get(key);
      await script('mermaid.js');
      if (!valid(node))return;
      if(graphTheme!==theme){
        window.mermaid.initialize({startOnLoad:false,theme,securityLevel:'strict',
          flowchart:{htmlLabels:false},htmlLabels:false,suppressErrorRendering:true,maxTextSize:50000,
          fontFamily:'-apple-system, PingFang SC, sans-serif'});
        graphTheme=theme;
      }
      const {svg}=await window.mermaid.render(id,graph);
      const markup=DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true,svgFilters:true},FORBID_TAGS:['script','foreignObject','image','a']});
      if(markup.length<512000)graphs.set(key,markup);
      if(graphs.size>32)graphs.delete(graphs.keys().next().value);
      return markup;
    });
    graphQueue=task.catch(()=>{});
    const graphic=await task;
    if (graphic && valid(node))node.replaceChildren(graphCopy(graphic,id));
  } catch {
    if(!valid(node))return;
    node.classList.add('diagram-error');
    node.title='暂时无法渲染，点击检查图表语法';
  }
}
export async function enhance(root,valid=()=>true,light=false) {
  await Promise.all([
    ...Array.from(root.querySelectorAll('.tex[data-tex]'),node=>typeset(node,valid)),
    ...Array.from(root.querySelectorAll('.diagram'),node=>drawGraph(node,valid,light))
  ]);
}
