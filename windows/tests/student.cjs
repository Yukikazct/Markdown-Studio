'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {zipSync,unzipSync,strToU8,strFromU8}=require('fflate');
const {root,until,results}=require('./harness.cjs');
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
  await p.locator('[data-issue=placeholder]').first().click();
  await p.keyboard.insertText('正确的内容');
  await p.waitForFunction(()=>window.studioSnapshot().includes('正确的内容'));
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
function cases(suite,host) {
  return {
    handin:()=>suite('Paste to submission • Word sample, reusable format, DOCX + PDF, math clipboard',host,()=>[],handin),
    checks:()=>suite('Before delivery • jump to source, failed images, AI citations and explicit override',host,tmp=>{
      fs.writeFileSync(tmp.file,'# 提交前检查\n\n【填写：研究目的】\n\n见式 \\eqref{abc}。相关研究[3]。citeturn0search2\n\n'+
        '![图 1](missing.png)\n\n![网络图片](https://example.invalid/disabled.png)\n\n| 组别 | 分数 |\n| --- | --- |\n| A | 8 | 12 |');
      return [tmp.file];
    },checkIssues)
  };
}
module.exports={cases};
