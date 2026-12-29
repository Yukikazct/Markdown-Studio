const {test} = require('node:test');
const assert = require('node:assert/strict');
const {ChangeSet} = require('@codemirror/state');
const {analyze,inlineFormula,blockTeX,parseTable,updateCell,makeTable} = require('../src/model.mjs');

test('标题层级、跳级、重复标题与文内目录，忽略围栏和公式',()=>{
  const sample='---\ntitle: 笔记\n---\n# 标题\n[ToC]\n\n### **细节**\n\n~~~md\n# 隐藏\n~~~\n\n$$\n# 隐藏\n$$\n\n细节\n===\n\n## 细节\n';
  const m=analyze(sample);
  assert.deepEqual(m.headings.map(h=>[h.id,h.level,h.depth,h.parent]),[
    ['标题',1,0,-1],['细节',3,1,0],['细节-1',1,0,-1],['细节-2',2,1,2]
  ]);
  assert.deepEqual(m.blocks.map(b=>b.name),['FrontMatter','ContentsBlock','FencedCode','FormulaBlock']);
});
test('标准表格与无表头表格分别解析，单元格外的空格和转义内容不变',()=>{
  const normal='| 维度 | 说明 |\n| --- | ---: |\n| Volume | 数据量<br>单位 |';
  assert.equal(analyze(normal).blocks[0].name,'Table');
  assert.equal(analyze(normal.slice(normal.indexOf('\n')+1)).blocks[0].name,'SimpleTable');
  const raw='名称  | 说明\n:--- | ---:\na\\|b | 有效  ';
  const t=parseTable(raw);
  assert.deepEqual(t.align,['left','right']);
  assert.deepEqual(t.rows[2],['a\\|b','有效']);
  assert.equal(updateCell(t,2,1,'新|值'),raw.replace('有效','新\\|值'));
  assert.equal(parseTable(makeTable(3,5)).columns,5);
});
test('区分价格、行内公式、转义、反引号与多种围栏',()=>{
  assert.equal(inlineFormula('$50 和 $70'),null);
  assert.equal(inlineFormula('$x^2$').tex,'x^2');
  assert.equal(inlineFormula('\\( x \\)').tex,' x ');
  assert.equal(blockTeX('\\[\nx^2\n\\]'),'x^2');
  const m=analyze('`$x$` $y$ \\$z\\$\n\n~~~\n$y$\n~~~\n\n```md\n[toc]\n```');
  assert.equal(m.tree.toString().match(/\bFormula\b/g).length,1);
  assert.deepEqual(m.blocks.map(b=>b.name),['FencedCode','FencedCode']);
});
test('增量解析结果与全量结构一致',()=>{
  const doc=('# 长文档\n\n正文\n\n## A\n\n- [ ] item\n\n').repeat(240);
  const prev=analyze(doc);
  const pos=doc.indexOf('正文',100);
  const changes=ChangeSet.of({from:pos,to:pos+2,insert:'## B'},doc.length);
  const text=doc.slice(0,pos)+'## B'+doc.slice(pos+2);
  const incremental=analyze(text,prev,changes);
  assert.deepEqual(incremental.headings,analyze(text).headings);
});

test('输入一半的公式和 YAML 不会吞掉后面的标题',()=>{
  for (const prefix of ['$$','$$x','---\ntitle: draft','\\[','$$x$$ 接着写正文']) {
    const source=prefix+'\n\n## 标题仍可见';
    assert.equal(analyze(source).headings.at(-1)?.title,'标题仍可见');
  }
});

test('公式标签、显式编号、交叉引用与正文分离',()=>{
  const {referenceAt,resolveReferences}=require('../src/equations.mjs');
  const source='$$x\\label{式:一}$$\n\n$$y\\tag{A.2}\\label{eq:b}$$\n\n式 \\eqref{eq:b}';
  const model=analyze(source);
  assert.equal(model.equations.length,2);
  assert.equal(model.equations[0].value,'x');
  assert.equal(model.equations[1].value,'y');
  assert.equal(model.labels.get('eq:b').printed,'(A.2)');
  assert.equal(referenceAt('\\ref{式:一}',0,model.labels).text,'1');
  assert.equal(referenceAt('\\eqref{eq:b}',0,model.labels).text,'(A.2)');
  assert.equal(referenceAt('\\eqref{missing}',0,model.labels).text,'\\eqref{missing}');
  assert.equal(resolveReferences('\\eqref{式:一}+\\ref{eq:b}',model.labels),'\\text{(1)}+\\text{A.2}');
  assert.equal(source.slice(model.equations[1].from,model.blocks[1].to),'$$y\\tag{A.2}\\label{eq:b}$$');
});

test('章节折叠边界包括子节且排除下一同级标题',()=>{
  const raw='# 书\n\n## 第一章\n\n正文\n\n### 子节\n\n细节\n\n## 第二章\n\n下文';
  const list=analyze(raw).headings;
  assert.equal(list[0].end,raw.length);
  assert.equal(list[1].end,list[3].from-1);
  assert.equal(list[2].end,list[3].from-1);
  assert.equal(list[3].end,raw.length);
});

test('连续编辑段落后，折叠范围、表格、公式、标签与引用偏移等于全量解析',()=>{
  const before=['# 笔记','$$x\\label{a}$$','第一段','## 标题','段落里有 **粗体** 和图片。','[图]: 图片.png',
    '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |','$$y\\label{b}$$','$$z\\label{b}$$','## 标题','尾行'].join('\n\n');
  let text=before,model=analyze(before);
  for(const [what,replacement] of [['尾行','尾行。'],['第一段','段'],['粗体','新内容'],['内容','替换'],['段落里','另起一段\n\n正文里'],
          ['正文里','## 新标题'],['尾行。','尾行。\n下一行'],['下一行','### 节末'],['图片.png','新图片.svg']]){
    const from=text.indexOf(what),to=from+what.length;
    assert(from>=0);
    const change=ChangeSet.of({from,to,insert:replacement},text.length);
    text=text.slice(0,from)+replacement+text.slice(to);
    const next=analyze(text,model,change);
    const {tree,...expected}=analyze(text),{tree:incremental,...actual}=next;
    assert.equal(incremental.toString(),tree.toString());
    assert.deepEqual(actual,expected);
    assert.equal(next.labels.get('b'),next.equations[1]);
    model=next;
  }
});
