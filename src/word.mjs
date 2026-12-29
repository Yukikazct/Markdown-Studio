import {zipSync,strToU8} from 'fflate';
import {png,embedGraph} from './doc-export.mjs';
import {editableEquation,xmlText as x} from './word-math.mjs';
import {wordStyles,footer,section,numbering,columnWeights,namespaces,rels,twips,value} from './word-styles.mjs';
import {normalizePublication,pageMetrics} from './publication.mjs';

const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const part=text=>strToU8(declaration+text);
const nsPackage='http://schemas.openxmlformats.org/package/2006';
const contentType='application/vnd.openxmlformats-officedocument.wordprocessingml.';
const special={document:'document.main',styles:'styles',numbering:'numbering',footer:'footer',footnotes:'footnotes'};
const formats={png:'image/png',jpg:'image/jpeg'};
const wrap=(tag,body)=>'<w:'+tag+'>'+body+'</w:'+tag+'>';
const relation=(id,kind,target,external=false)=>'<Relationship Id="'+id+'" Type="'+rels+'/'+kind+
  '" Target="'+x(target)+'"'+(external?' TargetMode="External"':'')+'/>';
const relationships=values=>part('<Relationships xmlns="'+nsPackage+'/relationships">'+values.join('')+'</Relationships>');
function run(text,o={}) {
  if (!text) return '';
  const props=(o.code?'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="微软雅黑"/>':'')+
    (o.bold?'<w:b/>':'')+(o.italic?'<w:i/>':'')+(o.strike?'<w:strike/>':'')+
    (o.link?value('color','195C91'):'')+(o.code?value('sz',20):'')+
    (o.mark?value('highlight','yellow'):'')+(o.underline||o.link?value('u','single'):'')+
    (o.vert?value('vertAlign',o.vert):'');
  const content=String(text).split(/([\t\n])/).filter(Boolean).map(v=>v==='\t'?'<w:tab/>':v==='\n'?'<w:br/>':
    '<w:t xml:space="preserve">'+x(v)+'</w:t>').join('');
  return wrap('r',(props?wrap('rPr',props):'')+content);
}
function para(body,style='Normal',extra='') {
  return wrap('p',wrap('pPr',value('pStyle',style)+extra)+body);
}
function drawing(rId,n,alt,width,height) {
  const size=' cx="'+Math.round(width)+'" cy="'+Math.round(height)+'"';
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent'+size+'/>'+
    '<wp:docPr id="'+n+'" name="Picture '+n+'" descr="'+x(alt.slice(0,1024))+'"/>'+
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'+
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'+
    '<pic:nvPicPr><pic:cNvPr id="'+n+'" name="Image '+n+'"/><pic:cNvPicPr/></pic:nvPicPr>'+
    '<pic:blipFill><a:blip r:embed="'+rId+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext'+size+'/></a:xfrm>'+
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'+
    '</wp:inline></w:drawing></w:r>';
}
function urlValue(href) {
  if (!/^https?:\/\/|^mailto:/i.test(href) || href.length>4096) return '';
  try {
    const url=new URL(href);
    if (!url.username && !url.password) return url.href;
  } catch {}
  return '';
}
function readPng(src) {
  const raw=atob(src.slice(src.indexOf(',')+1)),bytes=new Uint8Array(raw.length);
  for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export function base64(bytes) {
  const chunks=[];
  for (let i=0;i<bytes.length;i+=32766) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+32766))));
  return chunks.join('');
}
export function mathObject(el) {
  if (!el.classList.contains('math-error')) {
    try {return editableEquation(el.dataset.tex,el.classList.contains('tex-block'));} catch {}
  }
  return '';
}

class DocumentWriter {
  constructor(root,format) {
    this.root=root;this.format=format;this.metrics=pageMetrics(format);
    this.files={};this.links=[];this.noteLinks=[];this.lists=[];this.parts=[];this.anchors=new Map();this.notes=new Map();
    this.images=0;this.imageSize=0;this.equations=0;this.warnings=new Set();
    this.width=twips(this.metrics.contentWidth);
    for (const b of root.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id],.math-block[id]')) {
      if (!this.anchors.has(b.id)) this.anchors.set(b.id,{n:this.anchors.size+1,name:'ref_'+(this.anchors.size+1),target:b});
    }
    for (const li of root.querySelectorAll('.footnotes li[id]')) this.notes.set('#'+li.id,{n:this.notes.size+1,li});
  }
  bookmark(el,content) {
    const a=this.anchors.get(el.id);
    if (!a || a.target!==el) return content;
    return '<w:bookmarkStart w:id="'+a.n+'" w:name="'+a.name+'"/>'+content+'<w:bookmarkEnd w:id="'+a.n+'"/>';
  }
  async image(src,alt='',fraction=1,math=false,note=false) {
    if (!/^data:image\//i.test(src)) {
      this.warnings.add('未能嵌入的图片已保留说明文字');
      return run(alt||'【图片未加载】');
    }
    let image=new Image();
    image.src=src;
    await image.decode();
    const w=image.naturalWidth,h=image.naturalHeight;
    if (!w || !h) throw Error('图片尺寸无效。');
    const maxWidth=Math.min(this.metrics.contentWidth*36000*fraction,w*9525);
    const maxHeight=(math?14:this.metrics.contentHeight*.82)*36000;
    const scale=Math.min(maxWidth/w,maxHeight/h);
    if (!/^data:image\/(?:png|jpeg);base64,/i.test(src)) src=await png(src);
    const bytes=readPng(src);
    this.imageSize+=bytes.length;
    if (this.imageSize>64*1024*1024 || this.images>=800) throw Error('图片总量较大，请压缩图片后再导出 Word。');
    const n=++this.images,ext=/^data:image\/jpeg/i.test(src)?'jpg':'png',path='media/image'+n+'.'+ext;
    this.files['word/'+path]=[bytes,{level:0}];
    const id='img'+n;
    (note?this.noteLinks:this.links).push(relation(id,'image',path));
    return drawing(id,n,alt,w*scale,h*scale);
  }
  async inline(n,o={}) {
    if (n.nodeType===Node.TEXT_NODE) return run(n.nodeValue.replace(/\n/g,' '),o);
    if (n.nodeType!==Node.ELEMENT_NODE) return '';
    const tag=n.localName;
    if (n.matches('script,style,button,.lang-label,.footnote-backref,[hidden]')) return '';
    if (n.matches('.tex[data-tex]')) {
      const editable=mathObject(n);
      if (editable) {this.equations++;return editable;}
      const svg=n.querySelector('svg');
      if (svg) {
        this.warnings.add('少量复杂公式已作为图片保留');
        return this.image(await embedGraph(svg),n.dataset.tex,o.fraction||1,!n.classList.contains('tex-block'),o.note);
      }
      this.warnings.add('未识别的公式已保留原文');
      return run(n.dataset.tex||n.textContent);
    }
    if (tag==='img') return this.image(n.src,n.alt,o.fraction||1,false,o.note);
    if (tag==='br') return '<w:r><w:br/></w:r>';
    if (tag==='input') return run(n.checked?'☑ ':'☐ ');
    if (tag==='a') {
      const href=n.getAttribute('href')||'';
      if (this.notes.has(href) && !o.note) {
        const note=this.notes.get(href);
        return '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="'+note.n+'"/></w:r>';
      }
      let target;
      if (href.startsWith('#')) {
        let key=href.slice(1);try {key=decodeURIComponent(key);} catch {}
        const a=this.anchors.get(key);
        if (a) target='w:anchor="'+a.name+'"';
      } else if (urlValue(href)) {
        const links=o.note?this.noteLinks:this.links,id='link'+links.length;
        links.push(relation(id,'hyperlink',urlValue(href),true));target='r:id="'+id+'"';
      }
      const body=await this.inlines(n,{...o,link:!!target});
      return target?'<w:hyperlink '+target+'>'+body+'</w:hyperlink>':body;
    }
    const next={...o};
    if (['strong','b'].includes(tag)) next.bold=true;
    if (['i','em'].includes(tag)) next.italic=true;
    if (['s','del','strike'].includes(tag)) next.strike=true;
    if (['u','ins'].includes(tag)) next.underline=true;
    if (tag==='mark') next.mark=true;
    if (tag==='code') next.code=true;
    if (tag==='sup') next.vert='superscript';
    if (tag==='sub') next.vert='subscript';
    return this.inlines(n,next);
  }
  async inlines(el,opts={}) {
    const result=[];
    for (const n of el.childNodes) result.push(await this.inline(n,opts));
    return result.join('');
  }
  async list(el,depth=0) {
    const n=this.lists.push({ordered:el.localName==='ol',start:Math.max(1,Math.min(1000000,el.start||1)),depth:Math.min(depth,8)});
    let result='';
    for (const li of el.children) {
      if (li.localName!=='li') continue;
      let first=true,inline='';
      const flush=()=>{
        if (!inline) return;
        const num=first && !li.querySelector(':scope>input[type=checkbox]')?wrap('numPr',value('ilvl',0)+value('numId',n)):'';
        result+=para(inline,'ListParagraph',num+(num?'':'<w:ind w:left="'+(depth+1)*420+'"/>'));
        first=false;inline='';
      };
      for (const ch of li.childNodes) {
        if (ch.nodeType===3 && !ch.nodeValue.trim() && ch.nodeValue.includes('\n')) continue;
        if (ch.matches?.('ol,ul')) {flush();result+=await this.list(ch,depth+1);}
        else if (ch.matches?.('pre,div,table,blockquote')) {flush();result+=await this.block(ch);}
        else if (ch.localName==='p') {inline+=await this.inlines(ch);flush();}
        else inline+=await this.inline(ch);
      }
      flush();
    }
    return result;
  }
  async table(table) {
    const weights=columnWeights(table);
    if (!weights.length) return '';
    const sum=weights.reduce((a,b)=>a+b,0),widths=weights.map(v=>Math.floor(this.width*v/sum));
    widths[0]+=this.width-widths.reduce((a,b)=>a+b,0);
    const border=['top','left','bottom','right','insideH','insideV'].map(s=>'<w:'+s+' w:val="single" w:sz="4" w:color="B7BEC9"/>').join('');
    const margin=['top','left','bottom','right'].map(s=>'<w:'+s+' w:w="'+(['top','bottom'].includes(s)?45:95)+'" w:type="dxa"/>').join('');
    let xml='<w:tbl><w:tblPr><w:tblW w:w="'+this.width+'" w:type="dxa"/><w:tblBorders>'+border+'</w:tblBorders>'+
      '<w:tblLayout w:type="fixed"/><w:tblCellMar>'+margin+'</w:tblCellMar></w:tblPr>'+
      '<w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>';
    for (const row of table.rows) {
      const header=row.parentElement.localName==='thead'||row.cells[0]?.localName==='th';
      xml+='<w:tr><w:trPr><w:cantSplit/>'+(header?'<w:tblHeader/>':'')+'</w:trPr>';
      for (const [i,width] of widths.entries()) {
        const c=row.cells[i],aligned=c?.getAttribute('align');
        const align=['left','center','right'].includes(aligned)?aligned:'left';
        const text=c?await this.inlines(c,{bold:header,fraction:Math.max(.01,(width-210)/this.width)}):'';
        xml+='<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+width+'"/>'+
          (header?'<w:shd w:val="clear" w:fill="EEF2F6"/>':'')+'<w:vAlign w:val="center"/></w:tcPr>'+
          para(text,'TableText',(header?'<w:keepNext/>':'')+value('jc',align))+'</w:tc>';
      }
      xml+='</w:tr>';
    }
    return xml+'</w:tbl>';
  }
  async block(el,style='Normal') {
    if (el.nodeType===3) return el.textContent.trim()?para(run(el.textContent),style):'';
    if (el.nodeType!==1 || el.matches('[hidden],script,style,.footnotes,.footnotes-sep')) return '';
    const tag=el.localName;
    if (el.matches('.math-block')) {
      const tex=el.querySelector('.tex');
      if (!tex) return para(run(el.textContent),'Center');
      const body=await this.inline(tex);
      const number=el.querySelector('.eq-number')?.textContent;
      const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(this.width/2)+'"/><w:tab w:val="right" w:pos="'+this.width+'"/></w:tabs>';
      return para(this.bookmark(el,number?run('\t')+body+run('\t'+number):body),number?'Plain':'Center',number?tabs:'');
    }
    if (el.matches('.diagram')) {
      const svg=el.querySelector('svg');
      if (svg) return para(await this.image(await embedGraph(svg),'流程图'),'Center');
      this.warnings.add('图表未能绘制，已保留源码');
      return para(run(el.textContent),'Code');
    }
    if (el.matches('.toc')) {
      const lines=[];
      for (const link of el.querySelectorAll('a')) {
        const depth=+(link.className.match(/depth-(\d+)/)?.[1]||0);
        lines.push(para(await this.inline(link),'Plain','<w:ind w:left="'+Math.min(5,depth)*320+'"/>'));
      }
      return lines.join('');
    }
    if (/^h[1-6]$/.test(tag)) {
      const key=el.classList.contains('doc-title')?'Title':'Heading'+(el.className.match(/doc-heading(\d)/)?.[1]||'1');
      return para(this.bookmark(el,await this.inlines(el)),key);
    }
    if (tag==='ol'||tag==='ul') return this.list(el);
    if (tag==='table') return this.table(el);
    if (tag==='pre') return (el.querySelector('code')||el).textContent.split('\n').map(line=>
      para(run(line||' '),'Code','<w:shd w:val="clear" w:fill="F4F6F8"/>')).join('');
    if (tag==='hr') return para('','Plain','<w:pBdr><w:bottom w:val="single" w:sz="4" w:color="C9CED5"/></w:pBdr>');
    if (tag==='blockquote') return this.blocks(el,'Quote');
    if (el.matches('.doc-image')) style='Center';
    if (el.matches('.doc-meta')) style='Meta';
    if (el.matches('.doc-bib')) style='Bibliography';
    if (el.matches('.doc-caption')) style='Caption';
    if (el.matches('div,section,article,main,dl,details,figure') &&
        [...el.children].some(c=>c.matches('h1,h2,h3,h4,h5,h6,p,pre,ul,ol,blockquote,div,table,dt,dd')))
      return this.blocks(el,style);
    if (el.matches('img,.tex')) return para(await this.inline(el),'Center');
    const keep=(el.matches('.doc-follow')?'<w:keepNext/>':'')+(el.matches('.doc-keep')?'<w:keepLines/>':'');
    return para(await this.inlines(el),style,keep+(style==='Quote'?'<w:ind w:left="400" w:right="300"/>':''));
  }
  async blocks(container,style) {
    let xml='';
    for (const child of container.childNodes) xml+=await this.block(child,style);
    return xml;
  }
  async notesXml() {
    let xml='<w:footnotes'+namespaces+'>'+
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>'+
      '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>';
    for (const {n,li} of this.notes.values()) {
      const content=await this.inlines(li,{note:true});
      xml+='<w:footnote w:id="'+n+'">'+para('<w:r><w:footnoteRef/></w:r>'+run(' ')+content,'FootnoteText')+'</w:footnote>';
    }
    return xml+'</w:footnotes>';
  }
  add(name,text) {
    const filename='word/'+name+'.xml';
    this.files[filename]=part(text);
    this.parts.push('<Override PartName="/'+filename+'" ContentType="'+contentType+special[name]+'+xml"/>');
    if (name!=='document') this.links.push(relation(name,name,name+'.xml'));
  }
  async build() {
    const body=await this.blocks(this.root);
    this.add('document','<w:document'+namespaces+'><w:body>'+body+section(this.format)+'</w:body></w:document>');
    this.add('styles',wordStyles(this.format));
    if (this.format.pageNumbers) this.add('footer',footer());
    if (this.lists.length) this.add('numbering',numbering(this.lists));
    if (this.notes.size) this.add('footnotes',await this.notesXml());
    if (this.noteLinks.length) this.files['word/_rels/footnotes.xml.rels']=relationships(this.noteLinks);
    this.files['_rels/.rels']=relationships([relation('root','officeDocument','word/document.xml')]);
    this.files['word/_rels/document.xml.rels']=relationships(this.links);
    this.files['[Content_Types].xml']=part('<Types xmlns="'+nsPackage+'/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="xml" ContentType="application/xml"/>'+
      Object.entries(formats).map(([ext,type])=>'<Default Extension="'+ext+'" ContentType="'+type+'"/>').join('')+
      this.parts.join('')+'</Types>');
    return {bytes:zipSync(this.files,{level:6}),images:this.images,equations:this.equations,warnings:[...this.warnings]};
  }
}
export async function makeWord(root,config) {
  return new DocumentWriter(root,normalizePublication(config)).build();
}
