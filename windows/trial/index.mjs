import {createElement,ArrowRight,Play,ShieldCheck,FileUp,Info,FileCheck2,Copy,X,CircleCheck,CircleAlert} from 'lucide';
import {assessWord,checklist,evidenceFromNotice} from '../../src/word-review.mjs';
import {recognizeRequirements} from '../../src/requirements.mjs';
import {readSample} from '../../src/word-sample.mjs';

const $=s=>document.getElementById(s);
const icons={ArrowRight,Play,ShieldCheck,FileUp,Info,FileCheck2,Copy,X,CircleCheck,CircleAlert};
const icon=name=>{
  const node=createElement(icons[name]);
  node.setAttribute('aria-hidden','true');
  return node;
};
const element=(tag,text='',className='')=>{
  const node=document.createElement(tag);
  node.textContent=text;
  if (className) node.className=className;
  return node;
};
for (const token of document.querySelectorAll('[data-icon]')) token.replaceWith(icon(token.dataset.icon));

const file=$('file'),drop=$('drop'),input=$('notice'),run=$('run'),clear=$('reset'),summary=$('summary'),copy=$('copy');
const docx=(encoded,name)=>new File([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],name,
  {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
const example=docx(__EXAMPLE__,'统计练习.docx'),revised=docx(__REVISED__,__FILENAME__);
const isSample=f=>f===example||f===revised;
const instructions=__EXERCISE__;
let current,report,loadId=0;
const note=(text,bad=false)=>{$('msg').textContent=text;$('msg').classList.toggle('bad',bad);};
const showTrial=v=>{
  $('demo').disabled=v;$('try').disabled=v;
  $('empty').querySelector('h3').textContent=!v?'先试一份示例作业':current?'文档已就绪':'还需要一份 Word 作业';
  $('empty').querySelector('p').textContent=!v?'看看正文的字体、行距、字数和页边距与老师的要求有哪些差异。':
    current?'点击“开始检查”，生成当前文档的核对清单。':'请选择 .docx 文件，通知内容会留在当前页面。';
};
const status={warning:['差异','CircleAlert'],manual:['人工核对','Info'],ok:['已检查','CircleCheck']};
function clearReport() {
  report=undefined;
  $('empty').hidden=false;
  $('report').hidden=true;
  $('report').replaceChildren();
  copy.hidden=summary.hidden=$('download').hidden=true;
  if (copy.nextElementSibling?.classList.contains('copy-done')) copy.nextElementSibling.remove();
  summary.replaceChildren();
}
function reset() {
  current=null;input.value=file.value='';loadId++;clearReport();
  $('filename').textContent='拖入或选择 Word 文档';
  $('filehint').textContent='.docx · 最大 32 MB · 原文件不会被修改';
  note('留空可检查占位符、对话标记和未清理的修订。');
  clear.hidden=run.disabled=true;
  showTrial(false);
}
function choose(f) {
  if (!f) return;
  if (isSample(current) && !isSample(f) && input.value===instructions) input.value='';
  loadId++;clearReport();file.value='';
  clear.hidden=false;current=null;run.disabled=true;
  $('filename').textContent=f.name;
  if (!/\.docx$/i.test(f.name) || f.size>32*1024*1024) {
    showTrial(true);
    $('filehint').textContent='点击重新选择';
    note('请选择不超过 32 MB 的 .docx 文档。旧版 .doc 请先另存为 .docx。',true);
    return;
  }
  current=f;run.disabled=false;showTrial(true);
  $('filehint').textContent=Math.max(1,Math.round(f.size/1024)).toLocaleString()+' KB · 点击换一份文档';
  note(current===example?'示例采用虚构数据，通知中有意设置了几处格式差异。':'已选择文档。粘贴通知，或直接开始基础检查。');
}
async function copyText(text,button) {
  const label=button.ariaLabel||button.title;
  const active=report;
  try {
    await navigator.clipboard.writeText(text);
    if (report!==active || !button.isConnected) return;
    const caption=element('span','已复制','copy-done');
    button.after(caption);button.hidden=true;
    setTimeout(()=>{caption.remove();if (report===active) button.hidden=false;},1400);
  } catch {
    if (report!==active || !button.isConnected) return;
    $('infoTitle').textContent=label||'选择以下内容复制';
    $('noticeText').hidden=$('statement').hidden=true;
    const area=element('textarea');
    area.className='fallback';area.rows=10;area.readOnly=true;area.value=text;
    $('info').append(area);$('info').showModal();area.select();
    $('info').addEventListener('close',()=>{area.value='';area.remove();},{once:true});
  }
}
function renderResults() {
  const view=$('report');
  view.replaceChildren();view.hidden=false;$('empty').hidden=true;copy.hidden=false;
  const {stats,rows}=report;
  if (isSample(current)) {
    const after=current===revised,compare=element('div','','compare');
    const detail=element('div');
    detail.append(element('b',after?'修改稿':'原稿'),element('p',after?'补充加权均值示例，调整格式和文件名。':'可与按通知修改的另一份样稿对照。'));
    const other=element('button',after?'查看原稿':'查看修改稿','textbtn');
    other.id='compare';
    other.onclick=()=>{choose(after?example:revised);inspect();};
    compare.append(detail,other);view.append(compare);
  }
  const numbers=element('div','','stats');
  for (const [n,label] of [[stats.words,'正文字数'],[stats.tables,'表格'],[stats.equations,'Word 公式'],[stats.sources,'编号文献']]) {
    const stat=element('span');stat.append(element('b',n.toLocaleString()),label);numbers.append(stat);
  }
  const filters=element('div','','filters'),list=element('div','','rows');
  view.append(numbers,filters,list);
  for (const [type,[title,symbol]] of Object.entries(status)) {
    const group=rows.filter(r=>r.status===type);
    const button=element('button',title+' '+group.length);
    button.dataset.type=type;button.disabled=!group.length;
    button.onclick=()=>{
      for (const b of filters.children) b.setAttribute('aria-pressed',String(button===b));
      list.replaceChildren();
      for (const r of group) {
        const row=element('div','','report-row '+type),info=element('div');
        row.dataset.check=r.key;
        row.append(icon(symbol),info);info.append(element('h3',r.title));
        if (r.detail) info.append(element('p',r.detail));
        if (r.samples.length) {
          const d=element('details');d.append(element('summary','查看段落并复制定位文字'));
          for (const p of r.samples) {
            const b=element('button'),text=[...p.text.slice(0,180)].slice(0,42).join('');
            b.title='复制开头文字，回到 Word 按 Ctrl+F 查找';
            b.append(element('span','第 '+p.index+' 段'),text,icon('Copy'));
            b.onclick=()=>copyText(text,b);d.append(b);
          }
          info.append(d);
        }
        list.append(row);
      }
    };
    filters.append(button);
  }
  filters.querySelector('button:enabled')?.click();
  if (!rows.length) list.append(element('p','没有可检查的段落。','report-error'));
  $('download').hidden=!isSample(current);
  if (window.innerWidth<=800) {
    $('output').focus({preventScroll:true});
    $('output').scrollIntoView({block:'start'});
  }
}
function requirements(items,manual) {
  summary.hidden=false;
  const d=element('details');d.open=!!manual.length;
  d.append(element('summary','识别到 '+items.length+' 组要求'+(manual.length?' · '+manual.length+' 处需核对':'')));
  for (const {label,description} of items) {
    const p=element('p');p.append(element('b',label+'　'),description);d.append(p);
  }
  for (const item of manual.slice(0,10)) d.append(element('p','请核对　'+item,'unknown'));
  summary.append(d);
}
async function inspect() {
  if (!current) return;
  const file=current,id=++loadId;
  run.disabled=true;clearReport();note('正在本机读取文稿…');
  try {
    const bytes=new Uint8Array(await file.arrayBuffer());
    if (id!==loadId) return;
    const doc=readSample(bytes,undefined,true);
    const text=input.value.trim();
    const {items,manual}=recognizeRequirements(text);
    if (text) requirements(items,manual);
    report=assessWord(doc,file.name,evidenceFromNotice(items));
    renderResults();
    note(text&&!items.length?'未识别通知中的要求，仅完成基础检查。':isSample(current)?'示例含虚构数据，下载样稿可查看当前版本。':'检查结束。请核对已识别的要求及标记。',!!text&&!items.length);
  } catch(e) {
    note(e.message.replaceAll('样稿','文档'),true);
  } finally {if (id===loadId) run.disabled=false;}
}
drop.onclick=()=>file.click();
file.onchange=()=>choose(file.files[0]);
document.addEventListener('dragover',e=>{
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();drop.classList.add('active');
});
document.addEventListener('dragleave',e=>{if (!e.relatedTarget) drop.classList.remove('active');});
document.addEventListener('drop',e=>{
  drop.classList.remove('active');
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();choose(e.dataTransfer.files[0]);
});
input.oninput=()=>{
  if (report) {clearReport();note('要求已修改，请重新检查。');}
  showTrial(!!current||!!input.value);
  clear.hidden=!input.value&&!current;
};
$('demo').onclick=$('try').onclick=()=>{choose(example);input.value=instructions;inspect();};
clear.onclick=()=>{reset();drop.focus();};
run.onclick=inspect;
copy.onclick=()=>report && copyText(checklist(report),copy);
$('download').onclick=()=>{
  if (!isSample(current)) return;
  const url=URL.createObjectURL(current),a=element('a');
  a.href=url;a.download=current.name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
};
function info(legal=false) {
  $('infoTitle').textContent=legal?'许可与第三方声明':'离线运行与隐私说明';
  $('noticeText').hidden=!legal;$('statement').hidden=legal;
  $('info').showModal();
}
$('about').onclick=()=>info();
$('licenses').onclick=()=>info(true);
$('close').onclick=()=>$('info').close();
window.addEventListener('pageshow',e=>{if(e.persisted)reset();});
reset();
