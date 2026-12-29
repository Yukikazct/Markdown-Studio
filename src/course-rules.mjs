import {normalizePublication} from './publication.mjs';

export const sectionNames=['摘要','关键词','引言','结论','参考文献','附录','实验目的','实验原理','实验步骤','实验结果','数据分析','讨论','致谢'];
export const fieldNames=['学号','姓名','班级','课程','题目'];
export const separators=['_','-','+',' ',''];
export const submissionTypes={docx:'Word',pdf:'PDF',zip:'Word 和 PDF'};
const limit=(v,max)=>Number.isInteger(v) && v>=0 && v<=max?v:0;
const allowed=(values,options)=>Array.isArray(values)?[...new Set(values.filter(v=>options.includes(v)))]:[];
const ruleVersion='MarkdownStudio/course/1';

export function normalizeRules(input) {
  const v=input||{},order=allowed(v.order,fieldNames);
  return {min:limit(v.min,1000000),max:limit(v.max,1000000),sources:limit(v.sources,1000),
    sections:allowed(v.sections,sectionNames),order:order.length>=2?order:[],
    separator:separators.includes(v.separator)?v.separator:'_',
    target:typeof v.target==='string' && Object.hasOwn(submissionTypes,v.target)?v.target:''};
}
export function ruleError(rules) {
  if (rules.max && rules.max<rules.min) return '最高字数不能低于最低字数。';
  return '';
}
export function courseData(state) {
  // The portable file must never include a course title, pasted instructions,
  // document data, paths, the export name, or values of naming fields.
  const rules=normalizeRules(state.rules),error=ruleError(rules);
  if (error) throw Error(error);
  return {kind:ruleVersion,format:normalizePublication(state.format),rules};
}
export function readCourse(text) {
  let data;
  try {data=JSON.parse(text);} catch {}
  if (data?.kind!==ruleVersion || !data.format?.body || !data.rules)
    throw Error('请选择 Markdown Studio 导出的 .mdcourse 课程方案。');
  const result=courseData(data);
  // Reject malformed or newer files, including out-of-range controls.
  const equivalent=(a,b)=>{
    if (a===b) return true;
    if (!a||!b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
    return Object.keys(a).length===Object.keys(b).length &&
      Object.keys(a).every(key=>Object.hasOwn(b,key) && equivalent(a[key],b[key]));
  };
  if (!equivalent(result,data)) throw Error('方案中的字段或格式不受支持，请重新导出。');
  return result;
}
const plain=s=>s.trim().replace(/\\([\\*_[\]~$<>|])/g,'$1');
export function namingFields(text) {
  const fields={};
  const heading=/^#\s+([^\n]+)$/m.exec(text)?.[1];
  if (heading && !heading.includes('【填写：')) fields.题目=plain(heading).slice(0,100);
  const intro=text.slice(0,2400).split(/\n##\s/)[0];
  for (const m of intro.matchAll(/\*\*(学号|姓名|班级|课程)\*\*　([^　\n]{1,100})/g)) {
    if (!m[2].includes('【填写：')) fields[m[1]]=plain(m[2]);
  }
  return fields;
}
export function namedFile(rules,fields) {
  if (!rules.order.length || rules.order.some(key=>!fields[key]?.trim())) return '';
  return rules.order.map(k=>fields[k].trim()).join(rules.separator).replace(/[\\/:*?"<>|\x00-\x1F]/g,'-');
}
export const sectionAliases={
  '摘要':['摘要','中文摘要','内容摘要','Abstract'],'关键词':['关键词','关键字','Key words','Keywords'],
  '引言':['引言','绪论','前言','研究背景','Introduction'],
  '参考文献':['参考文献','参考资料','引用文献','文献目录','References','Bibliography'],
  '结论':['结论','结语','总结','结论与展望','结论与讨论','Conclusion'],
  '讨论':['讨论','分析与讨论','结果与讨论','结论与讨论','Discussion'],
  '实验步骤':['实验步骤','实验过程','实验方法','实验内容与步骤'],
  '数据分析':['数据分析','数据处理','实验数据与分析','结果分析','数据处理与分析'],
  '实验结果':['实验结果','实验数据','实验结果与分析','结果与讨论']
};
const labels=new Map(sectionNames.flatMap(key=>(sectionAliases[key]||[key]).map(item=>[item.toLowerCase(),key])));
function sectionLabel(s) {
  return s.replace(/^\s*(?:第[\d一二三四五六七八九十]+[章部分节]+|[（(]?[一二三四五六七八九十\d]+[、.．）)])\s*/,'')
    .replace(/[\s:：]+$/,'').trim().toLowerCase();
}
export function presentSections(headings,visible) {
  const found=new Set();
  const note=s=>{
    const value=sectionLabel(s);
    if (labels.has(value)) found.add(labels.get(value));
    if (value==='结论与讨论') found.add('结论');
    if (value==='结果与讨论') found.add('讨论');
  };
  for (const h of headings) note(h.title);
  // Allow short inline labels like “**关键词**：成本、时间” as well as headings.
  for (const m of visible.matchAll(/^[ \t]{0,3}[*_【]{0,3}([^\n：:*_】]{1,20})[*_】]{0,3}[：:]/gm)) note(m[1]);
  return found;
}
export function ruleProblems(state,checks) {
  const r=state.rules,issues=[];
  const add=(code,title,field)=>issues.push({code,title,field,severity:'warning'});
  if (checks.total<r.min) add('goal','距最低要求还差 '+(r.min-checks.total).toLocaleString()+' 字');
  if (r.max && checks.total>r.max) add('maxWords','超出字数上限 '+(checks.total-r.max).toLocaleString()+' 字');
  if (checks.sources<r.sources) add('sources','参考文献至少 '+r.sources+' 条，识别到 '+checks.sources+' 条编号文献');
  for (const title of r.sections) if (!checks.sections.has(title))
    add('section','未识别到“'+title+'”标题或标签');
  const expected=namedFile(r,state.fields);
  if (r.order.length) {
    if (!expected) add('naming','文件命名还缺 '+r.order.filter(k=>!state.fields[k]?.trim()).join('、'),'fields');
    else if (state.name.trim()!==expected) add('naming','文件名应按“'+r.order.join(r.separator)+'”排列','name');
  }
  if (r.target && state.type!==r.target) add('format','要求提交 '+submissionTypes[r.target]+'，当前选择了 '+submissionTypes[state.type],'type');
  return issues;
}
