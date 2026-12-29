'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {courseData,normalizeRules,namedFile,namingFields,readCourse,ruleProblems}=require('../src/course-rules.mjs');
const {recognizeRequirements,applyRequirements}=require('../src/requirements.mjs');
const {preset}=require('../src/publication.mjs');
const {review}=require('../src/review.mjs');
const notice='正文小四宋体，1.5 倍行距，首行缩进 2 字符。一级标题三号黑体，题目二号黑体居中。上下 2.54 cm 左右 3 cm，不少于 3000 字，至少 5 篇参考文献，必须有摘要/关键词，按 学号_姓名_题目 命名，提交 PDF。';
const exam=text=>{
  const {manual,items}=recognizeRequirements(text);
  const state={rules:normalizeRules(),format:preset('notes')};
  applyRequirements(state,items);
  return {manual,items,...state};
};
test('course notices are recognized locally and only confirmed properties are applied',()=>{
  const {rules,format,manual,items}=exam(notice);
  assert.equal(items.length,8);assert.deepEqual(manual,[]);
  assert.deepEqual(rules,{min:3000,max:0,sources:5,sections:['摘要','关键词'],order:['学号','姓名','题目'],separator:'_',target:'pdf'});
  assert.equal(format.body.font,'宋体');assert.equal(format.body.indent,2);
  assert.equal(format.title.size,22);assert.equal(format.title.align,'center');
  assert.equal(format.heading1.size,16);assert.equal(format.heading1.font,'黑体');
  assert.deepEqual(format.margins,[25.4,30,25.4,30]);
  assert.equal(format.heading2.size,12);
  const state={rules:normalizeRules(),format:preset('report')};
  applyRequirements(state,items.filter(i=>i.key==='counts'));
  assert.equal(state.rules.min,3000);assert.deepEqual(state.rules.sections,[]);
  assert.deepEqual(state.format,preset('report'));
});
test('formatting in Chinese messages supports independent scopes, Chinese numerals and full-width punctuation',()=>{
  const {rules,format}=exam('题目二号黑体，居中。一级标题小三号，二级标题四号，三级标题小四。正文仿宋，固定行距 ２２ 磅，英文用 Times New Roman，段前 6 磅，段后 3 磅。'+
    'A4，页边距上下各 25 毫米，左 3.1 厘米，右 2.0 厘米。取消页码。正文两千至三千字，参考文献不少于五篇。文件名为姓名-学号-课程名。需交Word和PDF。');
  assert.equal(format.body.font,'仿宋');assert.equal(format.body.exact,22);
  assert.equal(format.body.before,6);assert.equal(format.body.after,3);
  assert.equal(format.heading1.size,15);assert.equal(format.heading2.size,14);assert.equal(format.heading3.size,12);
  assert.deepEqual(format.margins,[25,20,25,31]);assert.equal(format.pageNumbers,false);
  assert.equal(rules.min,2000);assert.equal(rules.max,3000);assert.equal(rules.sources,5);
  assert.equal(rules.target,'zip');assert.equal(rules.separator,'-');assert.deepEqual(rules.order,['姓名','学号','课程']);
  assert.equal(exam('至少 1.2 万字').rules.min,12000);
  assert.equal(exam('正文 2,500 ~ 4,000 字').rules.max,4000);
});
test('negated, conflicting, approximate or section-specific rules are left for manual review',()=>{
  for (const input of ['摘要 300 字以内','不要用宋体','约3000字左右','提交 Word 或 PDF','正文不少于 3000 字，至多2000字',
    '正文宋体，正文楷体','正文行距 1.5 倍，正文行距固定为 20 磅','参考文献最多 5 条','需手写签名','封面另附，页眉写班级']) {
    const {manual,items}=recognizeRequirements(input);
    assert(manual.length>0,input);assert.equal(items.length,0,input);
  }
  assert.throws(()=>recognizeRequirements('长'.repeat(8001)),/分段/);
});
test('requirements check body, bibliography entries, named sections, filename and target independently',()=>{
  const {rules}=exam(notice);
  const text='# 课程作业\n\n**姓名**　示例同学　　**学号**　00012345\n\n## 一、摘要\n\n文字\n\n**关键词**：模拟\n\n## 参考文献\n\n[1] 文献\n\n~~~\n[2] 非文献\n~~~';
  const fields=namingFields(text),name=namedFile(rules,fields);
  assert.equal(name,'00012345_示例同学_课程作业');
  const state={rules,fields,name,type:'docx'},checks=review(text);
  assert.equal(checks.sources,1);
  assert.deepEqual(ruleProblems(state,checks).map(i=>i.code),['goal','sources','format']);
  const missing=review('~~~\n## 摘要\n~~~\n\n正常段落');
  assert.equal(ruleProblems({...state,fields:{}},missing).filter(i=>i.code==='section').length,2);
  assert(ruleProblems({...state,name:'自定义文件名'},checks).some(i=>i.field==='name'));
  assert(ruleProblems({...state,fields:{}},checks).some(i=>i.field==='fields'));
});
test('portable course schema is allowlisted, round-trips and never contains document-specific values',()=>{
  const config=exam(notice);
  config.fields={姓名:'SampleUser',学号:'0012356789'};
  config.format.source='PrivateSample';config.rules.fullText='PrivateText';
  const row=courseData(config),text=JSON.stringify(row);
  assert.doesNotMatch(text,/SampleUser|0012356789|PrivateSample|PrivateText|3000 字/);
  assert.deepEqual(readCourse(text),row);
  for (const invalid of ['null','{}','not json',text.replace('"宋体"','"font;unsafe"'),text.replace('"min":3000','"min":99999999'),
    text.replace('"学号"','"private"'),text.replace('{"kind"','{"other":"unknown","kind"')])
    assert.throws(()=>readCourse(invalid));
});
