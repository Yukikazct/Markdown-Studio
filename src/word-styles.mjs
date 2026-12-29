import {xmlText as x} from './word-math.mjs';
import {pageMetrics} from './publication.mjs';

export const wns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const rels='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const namespaces=' xmlns:w="'+wns+'" xmlns:r="'+rels+'" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'+
  ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'+
  ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
export const twips=mm=>Math.round(mm*1440/25.4);
export const value=(k,n)=>'<w:'+k+' w:val="'+x(n)+'"/>';
const fonts=s=>'<w:rFonts w:ascii="'+x(s.latin)+'" w:hAnsi="'+x(s.latin)+'" w:eastAsia="'+x(s.font)+'"/>';
const spacing=s=>'<w:spacing w:before="'+Math.round(s.before*20)+'" w:after="'+Math.round(s.after*20)+
  '" w:line="'+Math.round(s.exact?s.exact*20:s.leading*240)+'" w:lineRule="'+(s.exact?'exact':'auto')+'"/>';
function style(id,name,s,outline=-1,keep=false) {
  const base=id==='Normal'?'':value('basedOn','Normal');
  const pts=Math.round(s.size*2);
  return '<w:style w:type="paragraph" w:styleId="'+id+'"'+(id==='Normal'?' w:default="1"':'')+'>'+
    value('name',name)+base+value('next','Normal')+'<w:qFormat/><w:pPr>'+
    (keep?'<w:keepNext/><w:keepLines/>':'')+'<w:widowControl/><w:snapToGrid w:val="0"/>'+spacing(s)+
    '<w:ind w:firstLine="'+Math.round(s.indent*s.size*20)+'" w:firstLineChars="'+Math.round(s.indent*100)+'"/>'+
    value('jc',s.align)+(outline>=0?value('outlineLvl',outline):'')+'</w:pPr><w:rPr>'+fonts(s)+
    (s.bold?'<w:b/><w:bCs/>':'')+value('color','111111')+value('sz',pts)+value('szCs',pts)+
    '<w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:style>';
}
export function wordStyles(format) {
  const plain={...format.body,exact:0,leading:1.35,before:0,after:3,align:'left',indent:0,bold:false};
  const small={...plain,size:10.5};
  const center={...small,align:'center',after:5};
  return '<w:styles xmlns:w="'+wns+'">'+
    style('Normal','Normal',format.body)+style('Title','Title',format.title,-1,true)+
    [1,2,3].map(n=>style('Heading'+n,'heading '+n,format['heading'+n],n-1,true)).join('')+
    style('ListParagraph','List Paragraph',plain)+style('Plain','正文无缩进',plain)+
    style('Quote','Quote',{...plain,size:Math.min(11,plain.size)})+
    style('Code','代码',{...small,latin:'Consolas',font:'微软雅黑',size:10,after:0,leading:1.2})+
    style('TableText','表格内容',{...small,after:2,before:2,leading:1.2})+
    style('Bibliography','Bibliography',small)+style('FootnoteText','footnote text',{...small,size:9})+
    style('Center','居中',{...plain,align:'center'})+style('Meta','文稿信息',center,-1,true)+
    style('Caption','caption',center)+style('Footer','footer',center)+'</w:styles>';
}
export function section(format) {
  const {width,height,top,right,bottom,left}=pageMetrics(format);
  return '<w:sectPr>'+(format.pageNumbers?'<w:footerReference w:type="default" r:id="footer"/>':'')+
    '<w:pgSz w:w="'+twips(width)+'" w:h="'+twips(height)+'"/>'+
    '<w:pgMar w:top="'+twips(top)+'" w:right="'+twips(right)+'" w:bottom="'+twips(bottom)+
    '" w:left="'+twips(left)+'" w:header="'+twips(top/2)+'" w:footer="'+twips(bottom/2)+'" w:gutter="0"/></w:sectPr>';
}
export function footer() {
  return '<w:ftr xmlns:w="'+wns+'"><w:p><w:pPr>'+value('pStyle','Footer')+'</w:pPr>'+
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'+
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r>'+
    '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>';
}
export function numbering(lists) {
  const markup=lists.map(({ordered,start,depth},i)=>{
    const left=(depth+1)*420;
    return '<w:abstractNum w:abstractNumId="'+i+'"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">'+
      value('start',start)+value('numFmt',ordered?'decimal':'bullet')+value('lvlText',ordered?'%1.':'•')+
      value('lvlJc','left')+'<w:pPr><w:tabs><w:tab w:val="num" w:pos="'+left+'"/></w:tabs>'+
      '<w:ind w:left="'+left+'" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>';
  });
  return '<w:numbering xmlns:w="'+wns+'">'+markup.join('')+
    lists.map((_,i)=>'<w:num w:numId="'+(i+1)+'">'+value('abstractNumId',i)+'</w:num>').join('')+'</w:numbering>';
}
export function columnWeights(table) {
  const rows=Array.from(table.rows);
  const count=Math.max(0,...rows.map(r=>r.cells.length));
  if (count>63) throw Error('表格超过 Word 的 63 列限制，请先拆分。');
  if (!count) return [];
  const weights=Array(count).fill(2);
  for (const row of rows.slice(0,160)) Array.from(row.cells).forEach((cell,i)=>{
    const len=Array.from(cell.textContent.trim().slice(0,120)).reduce((n,c)=>n+(/[\x00-\x7f]/.test(c)?.58:1),0);
    weights[i]=Math.max(weights[i],Math.sqrt(Math.min(72,len)*2.1));
  });
  return weights;
}
