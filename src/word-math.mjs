import katex from 'katex';
import {escapeHtml as escape} from './model.mjs';

export const xmlText=value=>escape(String(value??'').toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,''));
const elem=(tag,content='')=>'<m:'+tag+'>'+content+'</m:'+tag+'>';
const val=(tag,value)=>'<m:'+tag+' m:val="'+xmlText(value)+'"/>';
const node=(tag,properties,content)=>elem(tag,(properties?elem(tag+'Pr',properties):'')+content);
function literal(value,style='') {
  const mathStyle=style==='normal'?'<m:nor/>':style==='bold'?val('sty','b'):style==='bold-italic'?val('sty','bi'):'';
  return node('r',mathStyle,'<m:t xml:space="preserve">'+xmlText(value)+'</m:t>');
}
const large=/^[∑∏∐∫∬∭∮⋂⋃⋁⋀⨁⨂]$/u;
function script(n,depth,operand='') {
  const [a,b,c]=Array.from(n.children);
  if (!a || !b) throw Error('上下标缺少参数');
  const tag=n.localName,upper=tag==='msup'||tag==='mover',two=!!c;
  const under=tag.includes('under')||tag.includes('over');
  const base=expression(a,depth),lo=upper?'':expression(b,depth),hi=upper?expression(b,depth):two?expression(c,depth):'';
  if (a.localName==='mo' && large.test(a.textContent)) {
    const props=val('chr',a.textContent)+val('limLoc',under?'undOvr':'subSup')+
      val('subHide',lo?0:1)+val('supHide',hi?0:1);
    return node('nary',props,elem('sub',lo)+elem('sup',hi)+elem('e',operand));
  }
  if (tag==='mover' && (n.getAttribute('accent')==='true' || b.getAttribute('accent')==='true')) {
    const accent=b.textContent;
    const mapped={'ˉ':'̅','¯':'̅','^':'̂','~':'̃','→':'⃗','˙':'̇','¨':'̈','ˇ':'̌','´':'́'}[accent]||accent;
    if ([...mapped].length!==1) throw Error('不支持此重音符号');
    return node('acc',val('chr',mapped),elem('e',base));
  }
  if (under) {
    let result=base;
    if (lo) result=elem('limLow',elem('e',result)+elem('lim',lo));
    if (hi) result=elem('limUpp',elem('e',result)+elem('lim',hi));
    return result;
  }
  return elem(two?'sSubSup':upper?'sSup':'sSub',elem('e',base)+(lo?elem('sub',lo):'')+(hi?elem('sup',hi):''));
}
function sequence(items,depth) {
  const values=[];
  for (let i=0;i<items.length;i++) {
    const item=items[i],next=items[i+1],base=item.firstElementChild;
    // MathML puts the first term after a sum/integral. Word has an explicit
    // operand slot. Leaving that slot empty inserts an editable placeholder.
    if (base?.localName==='mo' && large.test(base.textContent) &&
        /^(?:msub|msup|msubsup|munder|mover|munderover)$/.test(item.localName) &&
        /^(?:mi|mn|mrow|msub|msup|msubsup|mfrac|msqrt|mroot|mtable|mstyle)$/.test(next?.localName)) {
      values.push(script(item,depth+1,expression(next,depth+1)));
      i++;
    } else values.push(expression(item,depth+1));
  }
  return values.join('');
}
function expression(n,depth=0) {
  if (!n || depth>90) throw Error('公式嵌套过深');
  const items=Array.from(n.children),name=n.localName;
  const part=(c)=>expression(c,depth+1);
  switch (name) {
    case 'math':case 'semantics':case 'mrow':case 'mstyle':case 'mtd':case 'mpadded': {
      const fence=i=>items[i]?.localName==='mo' && items[i].getAttribute('fence')==='true';
      const left=fence(0),right=fence(items.length-1);
      if ((left||right) && items.length>Number(left)+Number(right)) {
        const first=left?items[0].textContent:'',last=right?items.at(-1).textContent:'';
        if ([...first].length<=1 && [...last].length<=1)
          return node('d',val('begChr',first)+val('endChr',last)+val('grow',1),
            elem('e',sequence(items.slice(left?1:0,right?-1:undefined),depth)));
      }
      return sequence(items,depth);
    }
    case 'annotation':case 'annotation-xml':case 'mphantom':return '';
    case 'mspace': {
      const w=parseFloat(n.getAttribute('width'));
      return literal(w>=1?'\u2003'.repeat(Math.min(5,Math.round(w))):w<=0?'':'\u2009','normal');
    }
    case 'mi':case 'mn':case 'mo':case 'mtext':case 'ms':
      if (n.textContent==='\u2061') return '';
      return literal(n.textContent,n.getAttribute('mathvariant') ||
        (name==='mtext'||(name==='mi' && n.nextElementSibling?.textContent==='\u2061')?'normal':''));
    case 'msub':case 'msup':case 'msubsup':case 'munder':case 'mover':case 'munderover':return script(n,depth+1);
    case 'mfrac':return node('f',val('type',/^0(?:[a-z]+)?$/.test(n.getAttribute('linethickness'))?'noBar':'bar'),
      elem('num',part(items[0]))+elem('den',part(items[1])));
    case 'msqrt':case 'mroot': {
      const square=name==='msqrt';
      return node('rad',val('degHide',square?1:0),elem('deg',square?'':part(items[1]))+elem('e',square?items.map(part).join(''):part(items[0])));
    }
    case 'mtable': {
      const columns=Math.max(0,...items.map(row=>row.children.length));
      if (!columns || columns>32 || items.length>256) throw Error('矩阵尺寸超限');
      return elem('m',items.map(r=>elem('mr',Array.from({length:columns},(_,i)=>elem('e',r.children[i]?part(r.children[i]):'')).join(''))).join(''));
    }
    default: throw Error('无法转换的数学结构');
  }
}
// KaTeX provides a restricted, local TeX-to-MathML parser. Only explicit
// structural primitives are translated. Unsupported input gets a visible
// warning and a visual fallback, never an unlabelled loss of equation content.
export function editableEquation(tex,display) {
  if (!tex || tex.length>24000) throw Error('公式为空或过长');
  const source=katex.renderToString(tex,{output:'mathml',displayMode:display,throwOnError:true,trust:false,strict:'ignore',maxExpand:700,maxSize:50});
  const template=document.createElement('template');
  template.innerHTML=source;
  const math=template.content.querySelector('math');
  const value=expression(math);
  if (!value || value.length>1024*1024) throw Error('公式结构过大');
  return elem('oMath',value);
}
