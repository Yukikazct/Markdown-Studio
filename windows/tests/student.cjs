'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {zipSync,unzipSync,strToU8,strFromU8}=require('fflate');
const {root,until,results}=require('./harness.cjs');
const exercise=require('../trial/exercise.cjs');
const sample=fs.readFileSync(path.join(root,'示例/统计练习与排版演示.md'),'utf8').replace(/\r\n?/g,'\n');
const output=(t,type)=>path.join(t.output,'导出 测试.'+type);
const readPart=(parts,file)=>strFromU8(parts['word/'+file+'.xml']);
const openReview=async(t)=>{
  await t.action('submitWork');
  await t.page.waitForSelector('#modal.submission[open]');
};
const paste=(p,selector,text,html='')=>p.evaluate(([selector,plain,html])=>{
  const data=new DataTransfer();data.setData('text/plain',plain);
  if (html) data.setData('text/html',html);
  document.querySelector(selector).dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
},[selector,text,html]);
const status=(p,expected)=>p.waitForFunction(s=>document.querySelector('.submit-message')?.textContent.includes(s),expected);
function schoolSample() {
  const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const styles='<w:styles '+ns+'><w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="正文"/>'+
    '<w:pPr><w:spacing w:line="440" w:lineRule="exact"/><w:ind w:firstLineChars="200"/></w:pPr>'+
    '<w:rPr><w:rFonts w:eastAsia="楷体" w:ascii="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:style>'+
    '<w:style w:type="paragraph" w:styleId="h1"><w:name w:val="标题 1"/><w:rPr><w:rFonts w:eastAsia="黑体"/>'+
    '<w:sz w:val="30"/><w:b/></w:rPr></w:style></w:styles>';
  const doc='<w:document '+ns+'><w:body><w:p><w:pPr><w:pStyle w:val="h1"/></w:pPr><w:r><w:t>PrivateHeading</w:t></w:r></w:p>'+
    '<w:p><w:r><w:t>PrivateSampleName 隐私样稿</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'+
    '<w:pgMar w:left="1701" w:top="1417" w:right="1134" w:bottom="1417"/></w:sectPr></w:body></w:document>';
  return Buffer.from(zipSync({'word/document.xml':strToU8(doc),'word/styles.xml':strToU8(styles),
    'word/comments.xml':strToU8('PrivateComments'),'word/vbaProject.bin':strToU8('non-executable test data')}));
}
async function handin(t,tmp) {
  const {page:p,snapshot}=t;
  await p.locator('#startPage [data-action=importText]').click();
  await paste(p,'textarea.import-text','~~~markdown\n'+sample+'\n~~~');
  await p.waitForSelector('.review-import:enabled');
  assert.match(await p.locator('.import-detail').textContent(),/移除外层/);
  await t.shot('import');
  await p.locator('.review-import').click();
  await p.waitForSelector('#modal.submission[open]');
  assert.equal(await snapshot(),sample);
  assert.equal(await p.locator('.submit-filename input').inputValue(),'00012345_示例同学_如何估计平均等候时间');
  assert.equal(await p.locator('.check-list button').count(),0);
  assert.match(await p.locator('.preview-stats').textContent(),/4 个可编辑公式/);
  await t.windowShot('submission');
  const upload=buffer=>p.locator('.sample-file').setInputFiles({name:'教学样稿.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer});
  await upload(Buffer.from('not-a-docx'));
  await status(p,'样稿无法读取');
  await upload(schoolSample());
  await status(p,'样稿已应用');
  assert.equal(await p.locator('[data-key="body.font"]').inputValue(),'楷体');
  assert.equal(await p.locator('[data-key="margins.3"]').inputValue(),'30');
  assert.equal(await p.locator('[data-key="body.exact"]').inputValue(),'22');
  await p.locator('.save-course').click();
  await p.locator('.course-editor input').fill('统计学基础');
  await p.locator('.add-course').click();
  await status(p,'课程方案已保存');
  const stored=await p.evaluate(()=>localStorage.getItem('studio-course-formats-v1'));
  assert.doesNotMatch(stored,/Private|隐私样稿|示例同学|00012345/);
  await p.locator('.submit-type').selectOption('zip');
  await p.locator('.submit-file').click();
  await status(p,'已导出');
  const bundle=fs.readFileSync(output(tmp,'zip')),files=unzipSync(bundle);
  assert.deepEqual(Object.keys(files).sort(),['导出 测试.docx','导出 测试.pdf']);
  const word=files['导出 测试.docx'],pdf=files['导出 测试.pdf'];
  assert.equal(strFromU8(pdf.subarray(0,5)),'%PDF-');
  const parts=unzipSync(word);
  assert(!Object.keys(parts).some(v=>/comments|vbaProject/.test(v)));
  const doc=readPart(parts,'document'),styles=readPart(parts,'styles');
  assert.doesNotMatch(doc+styles,/Private|隐私样稿/);
  assert.match(doc,/00012345/);assert.match(doc,/<m:nary>/);
  assert.match(doc,/w:left="1701"/);
  assert.match(styles,/w:eastAsia="楷体"/);
  assert.match(styles,/w:line="440" w:lineRule="exact"/);
  assert.equal((doc.match(/<m:oMath>/g)||[]).length,4);
  assert.equal((doc.match(/<w:tbl>/g)||[]).length,1);
  assert.match(readPart(parts,'footer'),/ PAGE /);
  for (const [key,bytes] of Object.entries({docx:word,pdf,zip:bundle})) fs.writeFileSync(path.join(results,'handin.'+key),bytes);
  await t.windowShot('submitted');
  await p.keyboard.press('Escape');
  await t.request('home');
  await until(()=>t.pages().length===2,'new start');
  const home=t.pages().at(-1);
  await home.waitForSelector('#startPage');
  await paste(home,'body','新作业\n\n公式','<h1>新作业</h1><p>等式 <span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math><span>x2</span></span></p>');
  await home.waitForSelector('.import-text');
  assert.match(await home.locator('.import-text').inputValue(),/\\\(x\^2\\\)/);
  assert.doesNotMatch(await home.locator('.import-text').inputValue(),/x2/);
  await home.locator('.review-import').click();
  await home.waitForSelector('#modal.submission[open]');
  await home.locator('.preset-list').selectOption('course:统计学基础');
  assert.equal(await home.locator('[data-key="body.font"]').inputValue(),'楷体');
  assert.equal(await snapshot(),sample);
}
async function checkIssues(t,tmp) {
  const p=t.page;
  await openReview(t);
  for (const id of ['artifact','equationRef','placeholder','missingImage','missingSource','remoteImage','table'])
    assert(await p.locator('[data-issue="'+id+'"]').count()>=1,id);
  assert.deepEqual(await p.locator('.preview-sheet tbody td').allTextContents(),['A','8','12']);
  assert.match(await t.snapshot(),/\| 组别 \| 分数 \|\n\| --- \| --- \|/);
  await t.windowShot('warnings');
  const before=await t.snapshot();
  await p.evaluate(()=>document.addEventListener('click',()=>{
    window.selectionDuringClick=String(getSelection());
  },{once:true}));
  await p.locator('[data-issue=placeholder]').first().click();
  await p.keyboard.insertText('正确的内容');
  await p.waitForFunction(()=>window.studioSnapshot().includes('正确的内容'));
  assert.equal(await p.evaluate(()=>window.selectionDuringClick),'【填写：研究目的】');
  assert.equal(await t.snapshot(),before.replace('【填写：研究目的】','正确的内容'));
  assert.doesNotMatch(await t.snapshot(),/【填写/);
  await t.action('export','pdf');
  await p.waitForSelector('#modal.submission[open]');
  assert.equal(await p.locator('.submit-type').inputValue(),'pdf');
  await p.locator('.submit-file').click();
  assert.equal(await p.locator('.submit-file').textContent(),'仍然导出');
  assert(!fs.existsSync(output(tmp,'pdf')));
  await p.locator('.submit-file').click();
  await status(p,'已导出');
  assert(fs.existsSync(output(tmp,'pdf')));
  assert(!fs.readFileSync(output(tmp,'pdf')).includes('example.invalid'));
  await p.locator('.submit-type').selectOption('docx');
  await p.locator('.submit-file').click();
  await p.locator('.submit-file').click();
  await status(p,'已导出');
  const doc=readPart(unzipSync(fs.readFileSync(output(tmp,'docx'))),'document');
  assert.match(doc,/>12<\/w:t>/);
  await p.keyboard.press('Escape');
}
async function course(t,tmp) {
  const {page:p}=t;
  const notice='题目小二号黑体居中，一级标题小三号黑体。正文楷体小四，固定行距 22 磅，首行缩进两字符。'+
    '上下各 2.5 cm，左右各 3 cm。正文 1500 至 3000 字，至少 4 篇参考文献。须有摘要、关键词、结论。按姓名-学号-题目命名，提交 PDF。';
  await openReview(t);
  await p.locator('.rule-tab').click();
  await p.locator('.rule-text').fill(notice);
  await p.locator('.recognize').click();
  assert.equal(await p.locator('.rule-preview input:checked').count(),8);
  assert.equal(await p.locator('[data-key="body.font"]').inputValue(),'宋体');
  await t.windowShot('requirements');
  await p.locator('.apply-rules').click();
  assert.equal(await p.locator('[data-key="body.font"]').inputValue(),'楷体');
  assert.equal(await p.locator('.submit-type').inputValue(),'pdf');
  assert.equal(await p.locator('.submit-filename input').inputValue(),'示例同学-00012345-如何估计平均等候时间');
  assert.equal(await p.locator('.rule-text').inputValue(),'');
  await p.locator('.review-tab').click();
  for (const issue of ['goal','sources','section']) assert(await p.locator('[data-issue='+issue+']').count()>=1);
  await t.windowShot('course-review');
  await p.locator('.edit-rules').click();
  await p.locator('[data-rule=max]').fill('100');
  await p.locator('.submit-file').click();
  await status(p,'最高字数不能低于最低');
  await p.locator('[data-rule=max]').fill('3000');
  await p.locator('.format-tab').click();
  await p.locator('.export-course').click();
  await status(p,'已导出方案');
  const file=fs.readFileSync(output(tmp,'mdcourse'));
  assert.doesNotMatch(file.toString(),/00012345|示例同学|截止|统计学|如何估计|固定行距|学号-题目|题目小二号|实验班/);
  assert.equal(JSON.parse(file).rules.sources,4);
  fs.writeFileSync(path.join(results,'course.mdcourse'),file);
  await p.keyboard.press('Escape');
  await t.action('export','docx');
  await p.waitForSelector('#modal.submission[open]');
  assert.equal(await p.locator('[data-key="body.font"]').inputValue(),'楷体');
  assert.equal(await p.locator('[data-issue=format]').count(),1);
  assert.equal(await p.locator('.submit-type').inputValue(),'docx');
  assert(!fs.existsSync(output(tmp,'docx')));
  await p.keyboard.press('Escape');
  await t.action('theme','dark');
  await p.waitForSelector('body.dark');
  await t.action('importText');
  await p.waitForSelector('.import-text');
  await paste(p,'.import-text','# 第二篇作业\n\n这是一份独立的演示文稿。');
  await p.locator('.review-import').click();
  await until(()=>t.pages().length===2,'new course document');
  const second=t.pages().at(-1);
  await second.waitForSelector('#modal.submission[open]');
  const upload=buffer=>second.locator('.course-file').setInputFiles({name:'课程方案.mdcourse',mimeType:'application/json',buffer});
  await upload(Buffer.from('{}'));await status(second,'请选择 Markdown Studio');
  await upload(file);await status(second,'已导入排版');
  assert.equal(await second.locator('[data-key="body.font"]').inputValue(),'楷体');
  assert.equal(await second.locator('[data-rule=min]').inputValue(),'1500');
  assert.equal(await second.locator('.submit-type').inputValue(),'pdf');
  assert.doesNotMatch(await second.locator('.submit-filename input').inputValue(),/示例同学|00012345/);
  await second.locator('.review-tab').click();
  await second.locator('[data-issue=naming]').click();
  await second.locator('[data-field=姓名]').fill('另一同学');
  await second.locator('[data-field=学号]').fill('00555521');
  assert.equal(await second.locator('.submit-filename input').inputValue(),'另一同学-00555521-第二篇作业');
  assert.equal(await second.locator('[data-issue=naming]').count(),0);
  assert.equal(await second.evaluate(()=>localStorage.getItem('studio-course-formats-v1')),null);
  await t.windowShot('course-dark',second);
  assert.equal(await t.snapshot(),sample);
}
async function revisedHandin(t,tmp) {
  const {page:p}=t;
  await openReview(t);
  assert.equal(await p.locator('.check-list button').count(),0);
  await p.locator('.rule-tab').click();
  await p.locator('.rule-text').fill(exercise.instructions);
  await p.locator('.recognize').click();
  assert.equal(await p.locator('.rule-preview input:checked').count(),5);
  await p.locator('.apply-rules').click();
  await p.locator('.format-tab').click();
  assert.equal(await p.locator('.submit-filename input').inputValue(),exercise.filename);
  assert.deepEqual(await p.locator('.check-list button').allTextContents(),[]);
  await p.locator('.export-course').click();
  await status(p,'已导出方案');
  const course=fs.readFileSync(output(tmp,'mdcourse'));
  const {readCourse}=require('../../src/course-rules.mjs');
  const {rules,format}=readCourse(course.toString());
  assert.equal(rules.min,300);assert.equal(rules.max,600);
  assert.deepEqual(format.margins,[25,30,25,30]);
  assert.doesNotMatch(course.toString(),/00012345|示例同学|如何估计|统计学|七点五分钟/);
  await p.locator('.submit-type').selectOption('zip');
  await p.locator('.submit-file').click();
  const archive=output(tmp,'zip');
  await until(()=>fs.existsSync(archive),'revised submission');
  const parts=unzipSync(fs.readFileSync(archive));
  const word=parts['导出 测试.docx'],pdf=parts['导出 测试.pdf'];
  assert.match(readPart(unzipSync(word),'document'),/七点五分钟/);
  assert.match(readPart(unzipSync(word),'document'),/<w:keepNext\/><w:keepLines\/>/);
  fs.writeFileSync(path.join(results,'revised.docx'),word);
  fs.writeFileSync(path.join(results,'revised.pdf'),pdf);
  fs.writeFileSync(path.join(results,'revised.mdcourse'),course);
  await p.keyboard.press('Escape');
  await t.action('checkWord');
  await p.locator('.word-file').setInputFiles({name:exercise.filename+'.docx',mimeType:'application/octet-stream',buffer:Buffer.from(word)});
  await p.waitForSelector('.word-status');
  await p.locator('.rule-text').fill(exercise.instructions);
  await p.locator('.compare-word').click();
  await p.waitForSelector('[data-check="body.ok"]');
  assert.deepEqual(await p.locator('.word-result.warning').allTextContents(),[]);
  assert.equal(await p.locator('[data-check="name"]').count(),1);
  const expected=require('../../src/review.mjs').review(exercise.revised(sample)).total;
  assert(expected>=300 && expected<=600);
  assert((await p.locator('.word-status').textContent()).includes(expected+' 正文字数'));
  assert.equal(await t.snapshot(),exercise.revised(sample));
}
async function wordCheck(t,tmp) {
  const p=t.page;
  await t.action('export','docx');
  const file=output(tmp,'docx');
  await until(()=>fs.existsSync(file),'checkable Word export');
  const bytes=fs.readFileSync(file);
  await t.request('home');
  await until(()=>t.pages().length===2,'open landing page');
  const home=t.pages().at(-1);
  await home.locator('#startPage [data-action=checkWord]').click();
  const upload=(el,buffer,name='作业.docx')=>home.locator(el).setInputFiles({name,mimeType:'application/octet-stream',buffer});
  const message=text=>home.waitForFunction(s=>document.querySelector('.word-message')?.textContent.includes(s),text);
  await upload('.word-file',Buffer.from('bad'));
  await message('文稿无法读取');
  await upload('.word-file',Buffer.from(zipSync({'word/document.xml':strToU8('<!DOCTYPE w:document><document/>')})));
  await message('自定义实体');
  await upload('.word-file',schoolSample());
  await home.waitForSelector('[data-check=embedded]');
  await home.locator('.word-file').setInputFiles(file);
  await message('原文件未修改');
  await home.waitForFunction(()=>document.querySelector('.word-status').textContent.includes('4 个 Word 公式'));
  const estimated=require('../../src/review.mjs').review(sample).total;
  assert.equal(estimated,255);
  assert((await home.locator('.word-status').textContent()).includes(estimated+' 正文字数'));
  assert.equal(await home.locator('[data-check=embedded]').count(),0);
  assert.equal(await home.locator('.word-result.warning').count(),0);
  await home.locator('.rule-text').fill('题目二号黑体居中。正文楷体小四，首行缩进 2 字符，固定行距 22 磅。A4，上下各 2.54 cm，左右各 3 cm。至少 1500 字，至少 3 篇参考文献。按学号_姓名_题目命名。');
  await home.locator('.compare-word').click();
  for (const id of ['body.line','body.font','words','sources','name','margin','paper','body.ok','title.ok'])
    assert.equal(await home.locator('[data-check="'+id+'"]').count(),1,id);
  assert.match(await home.locator('[data-check="body.font"]').innerText(),/宋体/);
  await home.locator('[data-check="body.font"] summary').click();
  assert.match(await home.locator('[data-check="body.font"] details button').first().innerText(),/一次观察/);
  await home.locator('[data-check="body.font"] summary').click();
  await t.windowShot('word-review',home);
  await home.locator('.use-preset').click();
  await upload('.reference-file',schoolSample(),'老师排版.docx');
  await message('已读取对照样稿');
  assert.equal(await home.locator('[data-check="body.font"]').count(),1);
  assert.doesNotMatch(await home.locator('#modal').innerText(),/PrivateHeading|PrivateSampleName|隐私样稿/);
  await upload('.reference-file',bytes,'本课程标准.docx');
  await home.waitForFunction(()=>document.querySelector('.reference-info').textContent.includes('本课程标准'));
  assert.equal(await home.locator('.word-result.warning').count(),0);
  await home.locator('.clear-reference').click();
  assert.match(await home.locator('.word-status').textContent(),/基础检查/);
  assert.equal(await t.snapshot(home),'');
  assert.deepEqual(fs.readFileSync(file),bytes);
  const distinct=Buffer.from(zipSync({'word/document.xml':strToU8(
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>待完成 【填写：来源】</w:t>'+
    '<w:commentReference w:id="0"/></w:r><w:ins><w:r><w:t>修订</w:t></w:r></w:ins></w:p></w:body></w:document>')}));
  await home.evaluate(buffer=>{
    // The next drop can arrive before the browser has delivered "close".
    document.querySelector('#modal').close();
    const data=new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(buffer),c=>c.charCodeAt(0))],'练习.docx'));
    document.body.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
  },distinct.toString('base64'));
  await home.waitForSelector('[data-check=placeholder]');
  for (const id of ['changes','comments']) assert.equal(await home.locator('[data-check='+id+']').count(),1);
  assert.equal(await t.snapshot(home),'');
  assert.equal((await t.request('recent',null,home)).filter(s=>s.endsWith('.docx')).length,0);
  await home.keyboard.press('Escape');
  assert.equal(await t.snapshot(p),sample);
}
const advanced=String.raw`# 数学与文献排版练习

## 一、线性代数

对角矩阵的特征值就是各对角元。以这个三阶矩阵为例，第一列和第三列的非零元素分别为 2 和 5。

$$
A=\begin{pmatrix}2&0&0\\0&3&0\\0&0&5\end{pmatrix}\label{eq:A}
$$

式 \eqref{eq:A} 的行列式为 $2\times3\times5=30$。一个变换示例如下。

$$
A\begin{bmatrix}1\\2\\3\end{bmatrix}=\begin{bmatrix}2\\6\\15\end{bmatrix}
$$

## 二、积分与极限

先求定积分，再将结果与等距分割的右端点和比较。[^sample]

$$
\int_{0}^{1} x^2\,\mathrm{d}x=\frac{1}{3},\qquad
\lim_{n\to\infty}\frac{1}{n^3}\sum_{k=1}^{n}k^2=\frac{1}{3}
$$

$$
f(x)=\begin{cases}x^2&x\ge0\\-x&x<0\end{cases}
$$

补充记号有 $\sqrt[3]{8}=2$、$\vec{a}$、$\hat{x}$、$\binom{5}{2}=10$ 和 $\alpha_{i}^{2}$。

## 三、提交前自检

1. 确认矩阵为三行三列。
2. 在 Word 中双击公式，确认可以继续编辑。
   - 注意上下标位置。
   - 检查脚注与正文之间的对应关系。

这是一个用来核对[文内链接](#一线性代数)和[外部链接](https://example.org/?a=1&b=2)的排版示例。

[^sample]: 这里的练习只用于检查排版，不代表分数或测验答案。[示例链接](https://example.org/note)
`;
async function checkAdvanced(t,tmp) {
  const p=t.page;
  await openReview(t);
  const warnings=await p.locator('.check-list button').allTextContents();
  assert.deepEqual(warnings,[]);
  await p.locator('.submit-type').selectOption('zip');
  await p.locator('.submit-file').click();
  await status(p,'已导出');
  const files=unzipSync(fs.readFileSync(output(tmp,'zip')));
  const [word,pdf]=['docx','pdf'].map(type=>files['导出 测试.'+type]);
  const parts=unzipSync(word),doc=readPart(parts,'document');
  for (const tag of ['m:m','m:rad','m:nary','m:acc','m:limLow','m:sSubSup','w:bookmarkStart','w:hyperlink','w:numPr','w:footnoteReference'])
    assert(doc.includes('<'+tag),tag);
  assert.equal((doc.match(/<m:oMath>/g)||[]).length,10);
  assert.match(doc,/<m:begChr m:val="\{"\/><m:endChr m:val=""\/>/);
  assert.doesNotMatch(doc,/<m:e><\/m:e><\/m:nary>/);
  assert.match(readPart(parts,'footnotes'),/检查排版/);
  assert.match(strFromU8(parts['word/_rels/footnotes.xml.rels']),/https:\/\/example.org\/note/);
  assert.match(readPart(parts,'numbering'),/bullet/);
  assert.match(strFromU8(parts['word/_rels/document.xml.rels']),/https:\/\/example.org\/\?a=1&amp;b=2/);
  fs.writeFileSync(path.join(results,'advanced.docx'),word);
  fs.writeFileSync(path.join(results,'advanced.pdf'),pdf);
  await p.keyboard.press('Escape');
}
function cases(suite,host) {
  return {
    handin:()=>suite('Paste to submission • Word sample, reusable format, DOCX + PDF, math clipboard',host,()=>[],handin),
    revised:()=>suite('Recheck • apply the notice, export both formats, compare the revised Word exercise',host,tmp=>{
      tmp.file=path.join(tmp.files,'修订后的统计练习.md');
      fs.writeFileSync(tmp.file,exercise.revised(sample));
      return [tmp.file];
    },revisedHandin),
    wordcheck:()=>suite('Word input • read-only checks, styles, notice, drag and drop, revisions, privacy',host,
      tmp=>[path.join(tmp.files,'统计练习与排版演示.md')],wordCheck),
    advanced:()=>suite('Advanced export • editable matrices and integrals, links, lists and footnotes',host,tmp=>{
      tmp.file=path.join(tmp.files,'数学排版.md');fs.writeFileSync(tmp.file,advanced);
      return [tmp.file];
    },checkAdvanced),
    course:()=>suite('Course notice • explicit recognition, review, private portable rules and filename completion',host,tmp=>{
      return [path.join(tmp.files,'统计练习与排版演示.md')];
    },course),
    checks:()=>suite('Before delivery • jump to source, failed images, AI citations and explicit override',host,tmp=>{
      fs.writeFileSync(tmp.file,'# 提交前检查\n\n【填写：研究目的】\n\n见式 \\eqref{abc}。相关研究[3]。citeturn0search2\n\n'+
        '![图 1](missing.png)\n\n![网络图片](https://example.invalid/disabled.png)\n\n| 组别 | 分数 |\n| --- | --- |\n| A | 8 | 12 |');
      return [tmp.file];
    },checkIssues)
  };
}
module.exports={cases};
