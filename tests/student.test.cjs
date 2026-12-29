'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cleanImport,importLabel}=require('../src/import-text.mjs');
const {draftText,templates,templateOf}=require('../src/templates.mjs');
const {review,deliveryText,locationIndex}=require('../src/review.mjs');

test('student prompts stay editable and all eight outlines have real navigation',()=>{
  assert.equal(new Set(templates.map(t=>t.id)).size,8);
  for (const t of templates) {
    const text=draftText(t,{title:'期末作业',name:'测试**\n### 不应生成新标题',student:'001234'});
    assert(text.startsWith('# 期末作业\n'));
    assert(!text.includes('\n### 不应'));
    assert.equal(templateOf(text),t);
    assert.match(text,/001234/);
    assert.equal(review(text).issues.filter(i=>i.code==='placeholder').length,text.match(/【填写/g).length);
  }
});
test('import strips only a complete labelled outer wrapper and preserves code and math',()=>{
  const body='#作业\n\n**一、方法**\n\n~~~js\n#这不是标题\n~~~\n\n$$\n#数学\n$$';
  const raw='\uFEFF~~~markdown\r\n'+body+'\r\n~~~';
  const output=cleanImport(raw);
  assert.equal(output.text,'# 作业\n\n## 一、方法\n\n~~~js\n#这不是标题\n~~~\n\n$$\n#数学\n$$');
  assert.equal(output.changes.length,2);
  assert.equal(importLabel(output.text),'作业');
  assert.equal(cleanImport('~~~md\nhello').text,'~~~md\nhello');
  assert.equal(cleanImport('~~~python\n#作业\n~~~').text,'~~~python\n#作业\n~~~');
  assert.equal(cleanImport(body,{headings:false}).text,body);
});
test('review skips code, links, comments and fenced examples, and preserves UTF-16 jump offsets',()=>{
  const text='# 作业\n\n<!-- TODO -->\n\n~~~md\n【填写：隐藏】\n[9]\n~~~\n\n' +
    '\x60TODO\x60 和 [1](https://example.org) 🚲 【填写：日期】\n\n[坏链接](#不存在)';
  const {issues}=review(text);
  assert.deepEqual(issues.map(i=>i.code).sort(),['anchor','placeholder']);
  for (const i of issues) {
    assert.equal(i.line,text.slice(0,i.from).split('\n').length);
    assert.equal(text.slice(i.from,i.to),i.code==='anchor'?'#不存在':'【填写：日期】');
  }
});
test('numeric citations, actual reference list, incomplete labels and model residue',()=>{
  const text='# 论文\n\n已有研究[1, 3-5]。未核实的出处 citeturn0search0\n\n'+
    '$$x \\label{eq:x}$$\n\n$$y \\label{eq:x}$$\n\n见 \\eqref{eq:y}\n\n## 参考文献\n\n[1] 甲.\n[2] 乙.\n[3] 丙.\n[3] 重复.';
  const {issues}=review(text);
  const hit=code=>issues.filter(i=>i.code===code);
  assert.equal(hit('missingSource').length,2);
  assert.equal(hit('unusedSource').length,1);
  for (const code of ['duplicateSource','artifact','duplicateEquation','equationRef']) assert.equal(hit(code).length,1,code);
});
test('review counts prose separately and catches output risks',()=>{
  const result=review('# 标题\n\n中文书写 test student\n\n~~~text\n中文\n~~~\n\n## 参考文献\n\n[1] 甲.');
  assert.equal(result.total,6);
  assert.equal(result.words,2);
  const broken=review('# 标题\n\n### 跳级\n\n|x|y|\n|--|--|\n|1|2|3|\n\n$$\n\n~~~text\n未结束');
  for (const name of ['level','table','delimiter','fence']) assert(broken.issues.some(i=>i.code===name),name);
  assert.equal(review('【填写：题目】'.repeat(5000)).issues.length,300);
});
test('delivery widens ragged Markdown headers without losing values, escapes or diagnostic offsets',()=>{
  const raw='| 试\\|验 | 值 |\n| --- | ---: |\n| 甲 | 2 | 3 |\n\n$$x$$\n\n';
  const doc=raw+raw+'![图](a.png)';
  assert.equal(deliveryText(doc),doc.replaceAll('值 |\n| --- | ---: |','值 |  |\n| --- | ---: | --- |'));
  const where=locationIndex(doc);
  assert.equal(where.end(where.line(doc.length)),doc.length);
  assert.equal(review(doc).issues.filter(i=>i.code==='table').length,2);
  assert.throws(()=>deliveryText('|A|B|\n|---|---|\n|'+'1|'.repeat(300)),/表格过大/);
});
