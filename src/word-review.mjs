import {normalizeRules,presentSections,sectionAliases,submissionTypes} from './course-rules.mjs';
import {containsPlaceholder,containsArtifact,proseStats} from './prose-stats.mjs';
import {sizeLabel} from './publication.mjs';

const roleNames={body:'正文',title:'题目',heading1:'一级标题',heading2:'二级标题',heading3:'三级标题'};
const properties={font:'中文字体',latin:'西文字体',size:'字号',line:'行距',indent:'首行缩进',align:'对齐',bold:'加粗',before:'段前',after:'段后'};
const alignment={left:'左对齐',right:'右对齐',center:'居中',both:'两端对齐'};
const margins=['上','右','下','左'];
const isReferences=s=>sectionAliases.参考文献.some(k=>k.toLowerCase()===s.replace(/^(?:第?[一二三四五六七八九十\d]+[章、.．]\s*)?/,'').replace(/[：:]$/,'').trim().toLowerCase());
const isText=p=>!p.styleName || !/^(?:code|代码|文稿信息|Meta|题注|caption|toc\s*\d+|目录\s*\d+)$/i.test(p.styleName);

function formatted(value,key) {
  if (key==='size') return sizeLabel(value);
  if (key==='bold') return value?'加粗':'常规';
  if (key==='align') return alignment[value];
  if (key==='indent') return value+' 字';
  if (key==='before' || key==='after') return value+' 磅';
  return String(value);
}
function styleValue(p,k) {
  if (k!=='line') return p[k];
  if (p.minimum) return '最小 '+p.minimum+' 磅';
  if (p.exact) return '固定 '+p.exact+' 磅';
  if (p.leading) return p.leading+' 倍';
}
function close(a,b,tolerance=0.02) {
  return a===b || typeof a==='number' && typeof b==='number' && Math.abs(a-b)<=tolerance;
}
export function evidenceFromNotice(items) {
  const expected={},rules=normalizeRules();
  for (const item of items) for (const {group,key,value} of item.changes) {
    if (group==='page') {
      if (key.startsWith('margin')) (expected.margins??=[])[Number(key.at(-1))]=value;
      else expected[key]=value;
    } else if (group==='counts'||group==='output'||group==='sections') rules[key]=value;
    else if (group==='naming') Object.assign(rules,value);
    else if (Object.hasOwn(roleNames,group)) {
      const style=expected[group]??={};
      if (key==='line') Object.assign(style,value);else style[key]=value;
    }
  }
  return {expected,rules:normalizeRules(rules),specific:items.map(it=>it.key)};
}

export function assessWord(file,name,reference={}) {
  const {paragraphs,observed,flags}=file;
  const rules=normalizeRules(reference.rules),expected=reference.expected||{};
  const rows=[],prose=[],sourceNumbers=new Set(),headings=[];
  let references=false,unnumbered=0;
  const add=(status,key,title,detail='',samples=[])=>rows.push({status,key,title,detail,samples:samples.slice(0,5)});
  const ok=(key,title,detail)=>add('ok',key,title,detail);
  const warn=(key,title,detail,samples)=>add('warning',key,title,detail,samples);
  const todo=(key,title,detail,samples)=>add('manual',key,title,detail,samples);
  for (const p of paragraphs) {
    const heading=p.key==='title'||p.key.startsWith('heading');
    if (isReferences(p.text)) {
      references=true;headings.push({title:p.text});continue;
    }
    if (heading) {references=false;headings.push({title:p.text});continue;}
    if (references) {
      const n=/^\s*(?:\[(\d{1,4})\]|(\d{1,4})[.、])(?=\D|$)/.exec(p.text);
      if (n) sourceNumbers.add(Number(n[1]||n[2]));else unnumbered++;
      continue;
    }
    if (isText(p)) prose.push(p);
  }
  const text=prose.map(p=>p.text).join('\n');
  const words=proseStats(text).total;
  const sections=presentSections(headings,text);
  const stats={words,sources:sourceNumbers.size,tables:file.tables,equations:file.equations,figures:file.figures,paragraphs:paragraphs.length};
  const risks=[
    ['placeholder','待填文字',containsPlaceholder],
    ['artifact','对话引用残留',containsArtifact],
    ['literal','疑似未排版的公式或 Markdown',s=>/\\(?:\(|\[|frac\{|begin\{|sqrt\{)|\$\$|^#{1,6}\s|\*\*[^*\n]{1,200}\*\*|^ *\|(?:\s*:?-{2,}:?\s*\|)+$/.test(s)],
    ['conflict','合并冲突标记',s=>/^(?:<{7}|>{7}) /.test(s)]
  ];
  let flagsFound=0;
  for (const [id,title,check] of risks) {
    const affected=paragraphs.filter(p=>isText(p)&&check(p.text));
    if (affected.length) {flagsFound++;warn(id,title,affected.length+' 段需要核对',affected);}
  }
  if (!paragraphs.length) todo('empty','未识别到普通文字段落','请打开原文件查看，当前文档可能只有图片、表格或特殊对象。');
  else if (!flagsFound) ok('text','未见常见的占位符和对话引用残留');
  if (file.comments) warn('comments','发现 '+file.comments+' 处批注引用','请确认是否应保留批注。');
  if (file.changes || file.trackedFormatting) warn('changes','文档含修订标记','文字变动 '+file.changes+' 处，格式变动 '+file.trackedFormatting+' 处。请在 Word 的“审阅”中核对。');
  if (flags.macro || flags.embedded) todo('embedded','文档含'+[flags.macro?'宏部件':'',flags.embedded?'嵌入文件':''].filter(Boolean).join('和'),'未加载或执行这些部件。请核对文件来源及提交要求。');
  if (file.chunks || file.textBoxes) todo('objects','部分特殊内容未统计','文档含文本框、内容控件或外部内容块，请打开原文确认。');
  if (file.sectionCount>1) todo('sections','多节文稿只核对最后一节的页面设置','请在 Word 中检查其他节。');
  if (rules.min || rules.max) {
    const bounds=[rules.min?'至少 '+rules.min+' 字':'',rules.max?'至多 '+rules.max+' 字':''].filter(Boolean).join('，');
    if (!paragraphs.length) todo('words','无法确认正文字数',bounds);
    else if (words<rules.min) warn('words','估算正文还差 '+(rules.min-words).toLocaleString()+' 字',bounds);
    else if (rules.max && words>rules.max) warn('words','估算正文超出 '+(words-rules.max).toLocaleString()+' 字',bounds);
    else ok('words','估算正文字数在要求范围内',bounds);
  }
  if (rules.sources) {
    const detail='至少 '+rules.sources+' 条，识别到 '+stats.sources+' 个不同编号。';
    if (stats.sources>=rules.sources) ok('sources','文献编号数量满足要求',detail);
    else if (unnumbered) todo('sources','需人工核对参考文献数量',detail+'自动编号和未编号条目需手动核对。');
    else warn('sources','参考文献编号可能不足',detail);
  }
  if (rules.sections.length) {
    const missing=rules.sections.filter(k=>!sections.has(k));
    if (missing.length) warn('required','未识别到部分章节标题或标签',missing.join('、'));
    else ok('required','已识别要求的章节标题或标签',rules.sections.join('、'));
  }
  if (rules.order.length) {
    const stem=name.replace(/\.docx$/i,'');
    const split=rules.separator?stem.split(rules.separator):[],id=rules.order.indexOf('学号');
    const label=rules.order.join(rules.separator);
    if (!rules.separator) todo('name','文件名无分隔符，请核对',label);
    else if (split.length<rules.order.length || split.some(s=>!s.trim()) || (id>=0 && !/\d/.test(split[id])))
      warn('name','文件名可能不符合命名规则','老师要求 '+label);
    else todo('name','请核对文件名中的个人信息','分隔符大致匹配。请逐项核对 '+label+'。');
  }
  if (rules.target && rules.target!=='docx') todo('type','还需要准备 PDF','要求提交 '+submissionTypes[rules.target]+'，此处只检查 Word。');
  if (expected.paper) {
    const actual=observed.paper;
    if (!actual) todo('paper','无法确认纸张','要求 '+expected.paper);
    else if (actual!==expected.paper) warn('paper','纸张不符','要求 '+expected.paper+'，读取到 '+actual);
    else ok('paper','纸张为 '+actual);
  }
  if (expected.margins) {
    const mismatches=[],unknown=[];
    expected.margins.forEach((target,i)=>{
      if (!Number.isFinite(target)) return;
      const actual=observed.margins?.[i];
      if (!Number.isFinite(actual)) unknown.push(margins[i]);
      else if (!close(target,actual,.15)) mismatches.push(margins[i]+'侧要求 '+target+' mm，读取到 '+actual+' mm');
    });
    if (mismatches.length) warn('margin','页边距不符',mismatches.join('。'));
    if (unknown.length) todo('margin','部分页边距无法读取',unknown.join('、'));
    if (!unknown.length && !mismatches.length) ok('margin','已指定的页边距匹配');
  }
  if (expected.pageNumbers!==undefined) todo('pages','请核对页码','要求'+(expected.pageNumbers?'显示':'不显示')+'页码。页脚和实际分页需在 Word 中查看。');
  for (const [role,label] of Object.entries(roleNames)) {
    const need=expected[role];
    if (!need) continue;
    const candidates=(role==='body'?prose:paragraphs).filter(p=>p.key===role);
    const keys=Object.keys(properties).filter(k=>styleValue(need,k)!=null);
    if (!keys.length) continue;
    if (!candidates.length) {
      if (role==='body'||reference.specific?.includes(role)) todo(role,'未识别到'+label+'样式','无法比较'+keys.map(k=>properties[k]).join('、'));
      continue;
    }
    const matched=[],unknown=[];
    for (const key of keys) {
      const applicable=candidates.filter(p=>key==='font'?/\p{Script=Han}/u.test(p.text):key==='latin'?/[a-z]/i.test(p.text):true);
      if (!applicable.length) continue;
      const target=styleValue(need,key),bad=[],actual=new Set();
      let skipped=0;
      for (const p of applicable) {
        const v=styleValue(p.format,key);
        if (v===undefined) {skipped++;continue;}
        if (!close(v,target,.03)) {bad.push(p);actual.add(formatted(v,key));}
      }
      if (bad.length) warn(role+'.'+key,label+properties[key]+'有差异',
        '要求 '+formatted(target,key)+'，'+bad.length+' 段读取到 '+[...actual].slice(0,3).join('、')+(bad.length>5?'。仅列出前 5 段':''),bad);
      else if (!skipped) matched.push(properties[key]);
      if (skipped) unknown.push(properties[key]+'（'+skipped+' 段）');
    }
    if (matched.length) ok(role+'.ok',label+'中符合要求的项目',matched.join('、'));
    if (unknown.length) todo(role+'.unknown',label+'部分格式无法确认',unknown.join('、')+'。可能继承自未声明的默认样式。');
  }
  const priority={warning:0,manual:1,ok:2};
  rows.sort((a,b)=>priority[a.status]-priority[b.status]);
  return {stats,rows};
}
export function checklist({stats,rows}) {
  // Keep snippets, names and paths out of the copyable list.
  return ['Word 交稿检查','正文估算 '+stats.words+' 字，编号文献 '+stats.sources+' 条，表格 '+stats.tables+' 张，公式 '+stats.equations+' 个。',
    ...rows.map(r=>({warning:'待修改',manual:'人工核对',ok:'已检查'}[r.status])+'　'+r.title+(r.detail?'　'+r.detail:'')),
    '仅供核对已识别的段落与格式，未验证文献、内容真实性或实际分页。'].join('\n');
}
