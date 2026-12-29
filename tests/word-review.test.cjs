'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {assessWord,evidenceFromNotice,checklist}=require('../src/word-review.mjs');
const {recognizeRequirements}=require('../src/requirements.mjs');

const paragraph=(index,text,format={},key='body')=>({index,text,key,format});
const file=(paragraphs,o={})=>({paragraphs,observed:{},flags:{},comments:0,changes:0,sectionCount:1,tables:0,equations:0,figures:0,...o});
const ref=s=>evidenceFromNotice(recognizeRequirements(s).items);
test('Word checks compare only specified properties and never invent missing evidence',()=>{
  const rules=ref('正文宋体，小四号，1.5 倍行距。左 3 cm，A4。');
  const observed={paper:'A4',margins:[20,30,25,30]};
  const setup=file([paragraph(1,'起点',{font:'宋体',size:12,leading:1.5}),paragraph(2,'终点',{font:'楷体',leading:1.5})],{observed});
  const {rows}=assessWord(setup,'作业.docx',rules);
  assert.deepEqual(rows.filter(r=>r.status==='warning').map(r=>r.key),['body.font']);
  assert.equal(rows.find(r=>r.key==='body.font').samples[0].index,2);
  assert.match(rows.find(r=>r.key==='body.unknown').detail,/字号/);
  assert.equal(rows.find(r=>r.key==='margin').status,'ok');
  assert.equal(rows.find(r=>r.key==='body.ok').detail,'行距');
  assert.doesNotMatch(rows.find(r=>r.key==='body.ok').title,/样式匹配/);
  assert(!rows.some(r=>/段前|加粗|缩进/.test(r.detail)));
});
test('a read-only report does not include excerpts, personal fields or paths',()=>{
  const data=file([paragraph(1,'PersonalName 00123344 TODO'),paragraph(2,'初稿[citation:5]')],{
    flags:{embedded:true},comments:3,changes:1,sectionCount:2
  });
  const result=assessWord(data,'C:/sample/00123344_PersonalName.docx',ref('按学号_姓名命名，提交 PDF。正文至少 1000 字。'));
  const keys=result.rows.map(r=>r.key);
  for (const key of ['changes','comments','embedded','placeholder','artifact','name','type','words','sections']) assert(keys.includes(key),key);
  assert.doesNotMatch(checklist(result),/PersonalName|00123344|初稿|sample|citation/);
});
test('minimum and exact line heights are distinct even at the same point size',()=>{
  const input=file([paragraph(1,'例文',{minimum:22})]);
  const {rows}=assessWord(input,'test.docx',ref('正文固定行距 22 磅。'));
  assert.match(rows.find(r=>r.key==='body.line').detail,/最小 22 磅/);
});
test('auto-numbering does not produce a false conclusion about missing bibliography items',()=>{
  const data=file([paragraph(1,'摘要',{},'heading1'),paragraph(2,'实际内容'),paragraph(3,'参考文献',{},'heading1'),
    paragraph(4,'[1] 一本书'),paragraph(5,'[1] 一本书'),paragraph(6,'未编号的来源')]);
  const {stats,rows}=assessWord(data,'练习.docx',ref('至少三篇参考文献，须有摘要、关键词。'));
  assert.equal(stats.sources,1);assert.equal(stats.words,4);
  assert.equal(rows.find(i=>i.key==='sources').status,'manual');
  assert.equal(rows.find(i=>i.key==='required').detail,'关键词');
});
