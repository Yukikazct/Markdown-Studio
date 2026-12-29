import {fonts,sizes,sizeLabel} from './publication.mjs';
import {sectionNames,submissionTypes,normalizeRules} from './course-rules.mjs';

const groups={body:'正文',title:'文稿题目',heading1:'一级标题',heading2:'二级标题',heading3:'三级标题',
  page:'页面',counts:'字数和文献',sections:'必备章节',naming:'文件命名',output:'交付格式'};
const alignments={两端对齐:'both',居中:'center',左对齐:'left',右对齐:'right'};
const styleNames={正文:'body',文稿题目:'title',论文题目:'title',题目:'title',主标题:'title',论文标题:'title',
  一级标题:'heading1',二级标题:'heading2',三级标题:'heading3','1级标题':'heading1','2级标题':'heading2','3级标题':'heading3'};
const labels=['上','右','下','左'];
const cnSizes=Object.entries(sizes).map(([n,s])=>[Number(n),s]).sort((a,b)=>b[1].length-a[1].length);
const western=['Times New Roman','Arial','Calibri','Cambria','Consolas'];
const cnDigit=s=>'零一二三四五六七八九'.indexOf(s.replace('两','二'));
const units={十:10,百:100,千:1000,万:10000};
function number(s) {
  if (Number.isFinite(Number(s))) return Number(s);
  if (/^\d+(?:\.\d+)?[千万]$/.test(s)) return Number(s.slice(0,-1))*units[s.at(-1)];
  let high=0,sum=0,digit=0;
  for (const c of s) {
    if (c==='万') {high=(sum+digit||1)*10000;sum=digit=0;}
    else if (units[c]) {sum+=(digit||1)*units[c];digit=0;}
    else if (cnDigit(c)>=0) digit=digit*10+cnDigit(c);
    else return NaN;
  }
  return high+sum+digit;
}
const quantity='(\\d{1,7}(?:\\.\\d{1,2})?[千万]?|[零一二两三四五六七八九十百千万]{1,12})';
const lower='(?:不少于|不得少于|不低于|至少|最低|≥|>=|起码)';
const upper='(?:不多于|不得多于|不超过|不得超过|至多|最多|最高|上限|≤|<=)';
const wordRange=new RegExp(quantity+'字?(?:至|到|[-~—–])'+quantity+'字');
const wordBound=new RegExp('('+lower+'|'+upper+')[:为]?'+quantity+'字|'+quantity+'字(及以上|以上|起|以内|以下|及以下)');
const sourceCount=new RegExp('(?:参考文献|参考资料|文献)(?:篇数|数量)?[:为]?'+lower+'?[:为]?'+quantity+'(?:篇|条|项|个|本)|'+lower+quantity+'(?:篇|条|项|个|本)(?:以上)?(?:参考文献|参考资料|文献)');
const namePattern=/(?:学号|姓名|班级|课程名?|论文题目|作业题目|题目|标题)(?:[_+\- ]?(?:学号|姓名|班级|课程名?|论文题目|作业题目|题目|标题)){1,4}/;
const nameItem=/学号|姓名|班级|课程名?|论文题目|作业题目|题目|标题/g;
const matchSize=s=>cnSizes.find(([,name])=>s.includes(name));
function decimal(v) {return Math.round(v*100)/100;}

// Local, explicit phrases only. The caller displays proposed changes and asks
// for confirmation. Free text is never passed to a model or written to a preset.
export function recognizeRequirements(input) {
  if (input.length>8000) throw Error('要求超过 8,000 字符，请分段识别。');
  const text=input.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1').replaceAll('\r','\n');
  const proposals=new Map(),conflicts=new Set(),manual=new Set(),sections=new Set();
  const mark=s=>{if (s.trim()) manual.add(s.trim().slice(0,60));};
  function add(group,key,value,description,part) {
    const id=group+'.'+key,old=proposals.get(id);
    if (conflicts.has(id)) return;
    if (old && JSON.stringify(old.value)!==JSON.stringify(value)) {
      proposals.delete(id);conflicts.add(id);mark('存在冲突，未应用'+groups[group]+'的同一设置');
      return;
    }
    proposals.set(id,{group,key,value,description,part});
  }
  for (const sentence of text.split(/[\n。；;!！?？]+/)) {
    let scope='body',sectionList=false,formatList=false;
    const parts=sentence.replace(/(?!^)(?=正文|[一二三123]级标题|主标题|论文标题|文稿题目|论文题目)/g,'，').split(/[，,]+/);
    for (let part of parts) {
      part=part.replace(/^[\s*#•·-]+/,'').trim();
      if (!part) continue;
      const raw=part.replace(/\s+/g,'');
      let hits=0;
      function put(group,key,value,description) {
        hits++;add(group,key,value,description,part);
      }
      function count(key,v,label,unit='字') {
        const n=number(v);
        if (Number.isInteger(n) && n>0 && n<=(key==='sources'?1000:1000000))
          put('counts',key,n,label+n+unit);
        else mark(part);
      }
      const negative=/禁止|不用|不要|不得用|不得采用|不可用|不能用|无需|不需要|不必|不含|不包括|不要求|不允许|不加(?:粗|页码)|取消|除外|去掉|勿用|不使用/.test(raw);
      if (/仅供参考|或者?|任选|二选一|word[\/／]pdf|pdf[\/／]word/i.test(raw) || (negative && !/^(?:不加粗|不加页码|无需页码|取消页码|不要页码|不显示页码)$/.test(raw))) {
        mark(part);sectionList=formatList=false;continue;
      }
      if (/截止|提交时间|查重|重复率|封面|页眉|页脚|装订|手写|签名|水印|题注|页数|页以内|字左右|约\d|查阅|原创|答辩|命名示例|示例[:：]|GB\/?T|[Aa][Ii]率|[Aa][Ii]生成|[Aa][Ii]检测/.test(raw)) mark(part);
      const naming=part.replace(/\s*([_+-])\s*/g,'$1').match(namePattern)?.[0];
      if (naming && /命名|文件名|格式为|按|[_+-]/.test(part)) {
        const names=naming.match(nameItem).map(s=>s.includes('题')?'题目':s==='课程名'?'课程':s);
        const gaps=naming.replace(nameItem,'X').split('X').slice(1,-1);
        if (new Set(gaps).size===1 && new Set(names).size===names.length) {
          put('naming','pattern',{order:names,separator:gaps[0]},names.join(gaps[0]));
          if (!gaps[0] || gaps[0]==='+') mark('请确认文件名是否需要保留分隔符');
        } else mark(part);
      }
      if (!naming) {
        const style=Object.keys(styleNames).find(k=>raw.startsWith(k));
        if (style) {scope=styleNames[style];sectionList=false;if (raw===style||raw===style+':') hits++;}
        if (/^(?:[四五六七八九4-9]级)?标题|^(?:目录|脚注|图注|表注|小标题|副标题|摘要|关键词|参考文献|封面|图表)/.test(raw) && !style)
          scope='other';
      }
      const range=wordRange.exec(raw),bound=wordBound.exec(raw);
      if ((range||bound) && !/(?:摘要|引言|关键词|前言|每[节段章]|每[一两二三四五六七八九十\d]*[个道]?题|标题|题目|附录|实验目的)/.test(raw) && !/^约|左右/.test(raw)) {
        if (range) {
          if (number(range[1])<=number(range[2])) {count('min',range[1],'至少 ');count('max',range[2],'最多 ');}
          else mark(part);
        } else {
          const min=new RegExp(lower+'|以上|^起$').test(bound[1]||bound[4]);
          count(min?'min':'max',bound[2]||bound[3],min?'至少 ':'最多 ');
        }
      } else if (/\d+字(?!符)/.test(raw) && !/缩进|字号/.test(raw)) mark(part);
      const refs=sourceCount.exec(raw);
      if (refs && !new RegExp(upper).test(raw)) count('sources',refs[1]||refs[2],'文献至少 ',' 条');
      if (/包含|包括|含有|必须有|须有|要求有|需有|应有|必备|必含|需含|须含|要有|章节[:为]|结构[:为]/.test(raw)) sectionList=true;
      if (sectionList) {
        for (const section of sectionNames) if (raw.includes(section)) {sections.add(section);hits++;}
      }
      const page=/(A[45]|Letter)(?:纸|页面|纸张)?/i.exec(raw);
      if (page) {
        const paper=page[1].length===2?page[1].toUpperCase():'Letter';
        put('page','paper',paper,paper);
      }
      if (/页码/.test(raw)) {
        if (/^(?:不加|无需|取消|不要|不显示)页码$/.test(raw)) put('page','pageNumbers',false,'无页码');
        else if (/居中|显示|添加|加入|标注|带页码|加页码/.test(raw)) put('page','pageNumbers',true,'显示页码');
        if (/奇偶|右|左|开始|从|第.+页|罗马/.test(raw)) mark(part);
      }
      for (const m of raw.matchAll(/(上下左右|上、下、左、右|上下|左右|上、下|左、右|上|右|下|左|四周|页边距)(?:页边距|边距)?(?:均为|均|各为|各|为|:)?(\d{1,2}(?:\.\d{1,2})?)(mm|cm|毫米|厘米|公分)/gi)) {
        const mm=+m[2]*(/^(mm|毫米)$/i.test(m[3])?1:10);
        if (mm<8 || mm>44) {mark(part);continue;}
        const which=['四周','页边距'].includes(m[1])?'上下左右':m[1];
        for (const [i,k] of labels.entries()) if (which.includes(k))
          put('page','margin'+i,Math.round(mm*10)/10,k+' '+decimal(mm)+' mm');
      }
      if (/提交|交付|上交|文件格式|交作业|交(?:word|pdf)|格式要求|上传|导出/i.test(raw)) formatList=true;
      if ((formatList || /^(?:word|docx|pdf)(?:版|格式|文档|文件)?$/i.test(raw)) && /\b(?:docx?|word|pdf)\b/i.test(raw)) {
        const pdf=/pdf/i.test(raw),word=/docx?|word/i.test(raw);
        const type=pdf && word?'zip':pdf?'pdf':'docx';
        put('output','target',type,submissionTypes[type]+(type==='zip'?'（打包为 ZIP）':''));
        if (type==='zip') mark('如需分别上传两份文件，请先解压作业包');
      }
      if (!naming && scope!=='other') {
        const style=(key,v,desc)=>put(scope,key,v,desc);
        const fontList=Object.keys(fonts).filter(font=>raw.includes(font));
        for (const font of fontList) style('font',font,font);
        for (const f of western) if (raw.toLowerCase().includes(f.replaceAll(' ','').toLowerCase())) style('latin',f,f);
        const size=matchSize(raw);
        const points=/(?:字号|字体大小)[:为]?(\d{1,2}(?:\.5)?)(?:磅|pt)/i.exec(raw);
        if (size || points) {
          const n=size?.[0]||Number(points[1]);
          if (n>=8 && n<=36) style('size',n,sizeLabel(n).split(' ')[0]);
        }
        const line=/(?:行距(?:为|:)?(?:固定值?|固定行距)?|固定(?:行距|值)?(?:为|:)?)(\d{1,2}(?:\.5)?)(?:磅|pt)|(\d{1,2}(?:\.5)?)(?:磅|pt)(?:固定)?行距/i.exec(raw);
        const multi=/(\d(?:\.\d{1,2})?)倍(?:行距)?|(?:行距[:为]?)(\d(?:\.\d{1,2})?)(?![.\d磅p])|([单双])倍行距/.exec(raw);
        if (line) {
          const n=Number(line[1]||line[2]);
          if (n>=10 && n<=60) style('line',{exact:n},'固定 '+n+' 磅');
          else mark(part);
        } else if (multi) {
          const n=Number(multi[1]||multi[2])||(multi[3]==='单'?1:2);
          if (n>=1 && n<=3 && (/行距/.test(raw)||/^\d(?:\.\d{1,2})?倍$/.test(raw)))
            style('line',{leading:n,exact:0},n+' 倍行距');
          else mark(part);
        }
        const indent=/(?:首行)?缩进(?:为|:)?([01234零一二两三四])个?(?:字符?|汉字|中文字符)/.exec(raw);
        if (indent || /首行不缩进/.test(raw)) {
          const n=indent?number(indent[1]):0;
          style('indent',n,'首行 '+n+' 字');
        }
        for (const m of raw.matchAll(/段([前后])[:为]?(\d{1,2}(?:\.\d)?)(?:磅|pt)/gi)) {
          if (+m[2]<=72) style(m[1]==='前'?'before':'after',+m[2],'段'+m[1]+' '+m[2]+' 磅');
          else mark(part);
        }
        if (/加粗|粗体/.test(raw)) style('bold',!/不加粗/.test(raw),/不加粗/.test(raw)?'常规':'加粗');
        for (const [word,align] of Object.entries(alignments)) if (raw.includes(word) && !raw.includes('页码')) style('align',align,word);
      } else if (/字号|字体|行距|缩进|加粗|居中|宋体|黑体/.test(raw) || matchSize(raw)) mark(part);
      if (!hits || /页边距/.test(raw) && !/mm|cm|毫米|厘米|公分/i.test(raw)) mark(part);
    }
  }
  if (sections.size) add('sections','sections',[...sections],[...sections].join('、'));
  if ((proposals.get('counts.min')?.value||0)>(proposals.get('counts.max')?.value||Infinity)) {
    proposals.delete('counts.min');proposals.delete('counts.max');mark('字数上下限冲突，请手动设置');
  }
  const items=[];
  for (const [key,label] of Object.entries(groups)) {
    const changes=[...proposals.values()].filter(v=>v.group===key);
    if (changes.length) items.push({key,label,description:changes.map(c=>c.description).join(' · '),changes});
  }
  return {items,manual:[...manual]};
}
export function applyRequirements(state,items) {
  const f=state.format,r=normalizeRules(state.rules);
  for (const {changes} of items) for (const {group,key,value} of changes) {
    if (group==='page') {
      if (key.startsWith('margin')) f.margins[Number(key.at(-1))]=value;
      else f[key]=value;
    } else if (group==='counts' || group==='sections' || group==='output') r[key]=value;
    else if (group==='naming') Object.assign(r,value);
    else if (key==='line') Object.assign(f[group],value);
    else f[group][key]=value;
  }
  state.rules=normalizeRules(r);
}
