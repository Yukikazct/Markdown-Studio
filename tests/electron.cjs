const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {launch,setup,results}=require('./harness.cjs');
const {assertPdfText}=require('./pdf-text.cjs');

const sample=[
  '# 研究笔记','', '[TOC]', '', '## 数据示例','',
  '你好，**原位编辑**。点击下面的任务。', '', '- [ ] 待勾选','- [x] 已勾选','',
  '| 维度 | 说明 |','| --- | ---: |','| Volume | 数据量<br>单位 |','| Velocity | 速率 |','',
  '## 公式','', '行内 $E=mc^2$ 以及 `$原文$`。','',
  '$$',String.raw`\int_0^1 x^2\,dx = \frac{1}{3}`,'$$','',
  '### 图示','', '```mermaid','flowchart LR',' A[阅读] --> B[输出]','```','',
  '~~~md','# 伪标题','$示例$','~~~','',
  '## 数据示例','', '这是另一个同名章节。','',
  '![本地图像](<测试 图.png>)','',
  '| --- | --- |','| 值 | 解释 |','',
  '<img alt="blocked" onerror="window.__bad=true" src="javascript:alert(1)">','',
  '<script>window.__bad=true;</script>','',
  '结尾的两个空格  ',''
].join('\n');
function check(msg) { console.log('✓',msg); }
const until=async(fn,limit=8000)=>{
  const start=Date.now();
  while(!await fn()){
    if (Date.now()-start>limit) throw Error('超时 '+fn.toString().slice(0,170));
    await new Promise(r=>setTimeout(r,80));
  }
};
async function setupDialog(app) {
  await app.evaluate(({dialog})=>{
    global.testDialog={messages:[],paths:[],transcript:[]};
    dialog.showSaveDialog=async (win,opts)=>{
      global.testDialog.transcript.push(['save',opts.title,opts.defaultPath]);
      const filePath=global.testDialog.paths.shift();
      return {canceled:!filePath,filePath};
    };
    dialog.showMessageBox=async (win,opts)=>{
      global.testDialog.transcript.push(['confirm',opts.message]);
      return {response:global.testDialog.messages.shift()??1};
    };
  });
}
async function suite() {
  const tmp=setup(),file=path.join(tmp.files,'带 空格的文稿.md'), second=path.join(tmp.files,'另一份.md');
  const bytes=s=>Buffer.from('\ufeff'+s.replaceAll('\n','\r\n'));
  fs.writeFileSync(file,bytes(sample));
  fs.writeFileSync(second,'# 第二篇文章\n\n文件夹查找专用文字。');
  fs.mkdirSync(path.join(tmp.files,'子目录'));
  fs.writeFileSync(path.join(tmp.files,'子目录','子文稿.md'),'# 子文稿');
  fs.writeFileSync(path.join(tmp.files,'测试 图.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2lsAAAAASUVORK5CYII=','base64'));
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {page:p,app,action,register,shot,snapshot,cleanup,errors}=ctx;
  const locator=s=>p.locator(s);
  const wait=ms=>p.waitForTimeout(ms);
  const runMenu=async (section,label)=>{
    const found=await app.evaluate(({Menu,BrowserWindow},[section,label])=>{
      const item=Menu.getApplicationMenu().items.find(n=>n.label===section)?.submenu?.items.find(n=>n.label===label);
      if(!item)return false;
      item.click(undefined,BrowserWindow.getFocusedWindow());
      return true;
    },[section,label]);
    assert(found,'找不到菜单 '+section+' '+label);
  };
  const answers=async (messages=[],paths=[])=>app.evaluate((_e,{messages,paths})=>{
    global.testDialog.messages.push(...messages);global.testDialog.paths.push(...paths);
  },{messages,paths});
  const start=Date.now();
  try {
    await setupDialog(app);
    await p.waitForSelector('.cm-editor');
    assert.equal(await snapshot(),sample);
    assert.equal(await locator('#fileName').textContent(),path.basename(file));
    assert.equal(await locator('#outline .tree-row').count(),5);
    assert.equal(await locator('.ContentsBlock a').count(),5);
    assert.equal(await locator('.task-box').count(),2);
    assert.equal(await locator('.live-block.Table th').count(),2);
    assert.equal(await locator('.live-block.Table td br').count(),1);
    assert.equal(await locator('.ContentsBlock a').last().getAttribute('href'),'#数据示例-1');
    assert.equal(await p.evaluate(()=>window.__bad),undefined);
    await shot('A-写作');
    check('启动时显示传入的文件，保留 BOM / CRLF，标题层级和 [TOC] 正确');
    await runMenu('文件','保存');
    await wait(200);
    assert.deepEqual(fs.readFileSync(file),bytes(sample));
    await locator('#outline .tree-row .twisty').first().click();
    assert.equal(await locator('#outline .tree-row').count(),1);
    await locator('#outline .tree-row .twisty').first().click();
    await locator('#sideSearch').click();await locator('#sideInput').fill('公式');
    assert.equal(await locator('#outline .tree-row').count(),1);
    await locator('#sideInput').press('Escape');
    await locator('.ContentsBlock a').last().click();
    await wait(350);
    assert(await p.evaluate(()=>document.querySelector('.cm-scroller').scrollTop>80));
    await locator('#outline .tree-row').first().click();
    await wait(300);
    check('折叠大纲、筛选、同名章节跳转及原样保存');
    await locator('.task-box').first().click();
    const checked=sample.replace('- [ ] 待勾选','- [x] 待勾选');
    assert.equal(await snapshot(),checked);
    await runMenu('编辑','撤销');await until(async()=>await snapshot()===sample);
    await runMenu('编辑','重做');await until(async()=>await snapshot()===checked);
    await locator('.live-block.Table td').first().click();
    await locator('.cell-editor').fill('Volume | 总量');
    const tableEdited=checked.replace('Volume','Volume \\| 总量');
    assert.equal(await snapshot(),tableEdited);
    await runMenu('文件','保存');
    await until(()=>fs.readFileSync(file).equals(bytes(tableEdited)));
    await locator('.live-block.Table td').first().click();
    await p.keyboard.press('Tab');
    await wait(120);
    assert.equal(await locator('.cell-editor').inputValue(),'数据量<br>单位');
    await locator('.table-tools button[title="在下方插入行"]').first().click();
    await wait(200);await p.keyboard.press('Escape');
    assert.equal(await locator('.live-block.Table tr').count(),4);
    await action('undo');await until(async()=>await snapshot()===tableEdited);
    check('任务勾选、撤销重做、表格编辑保存、竖线转义、Tab、插入行');
    await locator('#outline .tree-row').nth(2).click();
    await p.waitForSelector('.live-block.FormulaBlock mjx-container svg');
    assert.equal(await locator('.inline-formula').count(),1);
    await locator('.inline-formula').click();
    assert.equal(await locator('.editing-inline').textContent(),'$E=mc^2$');
    await locator('.live-block.FormulaBlock').click();
    await p.waitForSelector('.math-edit-preview svg');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.live-block.FormulaBlock mjx-container svg');
    await shot('A-公式');
    check('行内/独立公式、本地 MathJax SVG、点击进入源码与退出');
    await runMenu('视图','源代码模式');
    await p.waitForSelector('.cm-editor.source');
    assert.equal(await snapshot(),tableEdited);
    await runMenu('视图','阅读模式');
    await p.waitForSelector('#preview .diagram svg');
    await p.waitForSelector('#preview mjx-container svg');
    assert.equal(await locator('#preview .tex').count(),2);
    assert.equal(await locator('#preview .toc a').count(),5);
    assert.equal(await locator('#preview table').count(),2);
    assert.equal(await locator('#preview th').first().textContent(),'维度');
    assert.equal(await locator('#preview table').last().locator('td').count(),2);
    assert((await locator('#preview pre').allTextContents()).some(s=>s.includes('$示例$')));
    assert.equal(await locator('#preview script, #preview [onerror]').count(),0);
    assert.equal(await p.evaluate(()=>window.__bad),undefined);
    await until(()=>p.evaluate(()=>document.querySelector('#preview img[alt="本地图像"]')?.naturalWidth===1));
    await shot('A-阅读');
    await action('mode','split');
    await p.waitForSelector('body[data-view="split"]');
    await shot('A-分栏');
    check('源码、阅读、分栏、图表、相对路径图像、安全 HTML、特殊表格、代码中的公式');
    await action('mode','writing');await p.waitForSelector('.cm-editor.writing');
    await action('replace');
    await locator('.finder input').first().fill('数据示例');
    await locator('.finder input').last().fill('测试标题');
    await locator('.finder [data-all]').click();
    await until(async()=>(await snapshot()).includes('测试标题'));
    await locator('.finder [data-close]').click();
    await action('undo');await until(async()=>await snapshot()===tableEdited);
    await action('theme','dark');
    await p.waitForSelector('body.dark');
    await action('files');
    await p.waitForSelector('#files .tree-row');
    assert.equal(await locator('#files .tree-row').count(),3);
    await locator('#files .tree-row').first().click();
    await until(async()=>await locator('#files .tree-row').count()===4);
    await shot('A-夜间');
    await action('folderSearch');
    await locator('.look-up').fill('专用文字');
    await p.waitForSelector('.matches button');
    assert((await locator('.matches button').first().textContent()).includes('另一份.md'));
    await p.keyboard.press('Escape');
    await action('theme','light');
    await action('outline');
    check('整篇替换与撤销、夜间主题、文件树和文件夹全文搜索');
    await action('settings');
    await p.waitForSelector('#modal[open]');
    await locator('select[name="engine"]').selectOption('katex');await locator('#accept').click();
    await action('mode','preview');
    await p.waitForSelector('#preview .katex');
    assert.equal(await locator('#preview .katex').count(),2);
    await action('settings');await locator('select[name="engine"]').selectOption('mathjax');await locator('#accept').click();
    await action('mode','writing');
    await p.waitForSelector('.cm-editor.writing');
    check('偏好设置切换 KaTeX 及 MathJax');
    const exportList=process.env.FAST?['html']:['html','pdf','docx','png','txt','odt','epub','tex'];
    for (const type of exportList) {
      const out=path.join(tmp.base,'导出.'+type);
      await answers([],[out]);
      await action('export',type);
      await until(()=>fs.existsSync(out),16000);
      const data=fs.readFileSync(out);
      fs.copyFileSync(out,path.join(results,'output.'+type));
      assert(data.length>60,type);
      if (type==='html') {
        const html=data.toString();
        assert(!html.includes('studio-image:') && !html.includes('<script>') && !html.includes('onerror='));
        assert(html.includes('data:image/png;base64,')&&html.includes('<mjx-container')&&html.includes('<svg'));
        assert(html.includes('href="#数据示例-1"'));
      }
      if (type==='pdf') {
        assert.equal(data.subarray(0,5).toString(),'%PDF-');
        assertPdfText(out,['研究笔记','数据示例','这是另一个同名章节','原位编辑','维度','原文','伪标题','阅读','输出']);
      }
      if (type==='docx') {
        const xml=execFileSync('unzip',['-p',out,'word/document.xml'],{encoding:'utf8'});
        assert(xml.includes('研究笔记')&&xml.includes('oMath'));
      }
      if (type==='png') assert.equal(data.subarray(1,4).toString(),'PNG');
      if (type==='txt') assert(data.toString().includes('研究笔记'));
      if (['odt','epub'].includes(type)) execFileSync('unzip',['-tq',out]);
      check('导出并读取 '+type.toUpperCase());
    }
    const newEvent=app.waitForEvent('window');
    await runMenu('文件','新建');
    const w=await register(await newEvent);
    await w.waitForSelector('.cm-content');
    assert.equal(await snapshot(w),'');
    await w.keyboard.type('## ');await w.keyboard.insertText('中文写作');await w.keyboard.press('Enter');
    await w.keyboard.type('**Hello**');await w.keyboard.press('Enter');
    await w.keyboard.type('- [ ] task');await w.keyboard.press('Enter');
    assert.equal(await snapshot(w),'## 中文写作\n\n**Hello**\n\n- [ ] task\n- [ ] ');
    await w.keyboard.press('Enter');await w.keyboard.press('Enter');
    await w.keyboard.type('```js');await w.keyboard.press('Enter');
    await w.keyboard.type('const a = 1;');await w.keyboard.press('Escape');
    await w.waitForSelector('.live-block.FencedCode .hljs-keyword');
    const fresh=path.join(tmp.files,'新文档.md');
    await answers([], [fresh]);
    await action('save',null,w);
    await until(()=>fs.existsSync(fresh));
    assert.deepEqual(fs.readFileSync(file),bytes(tableEdited));
    assert.equal(fs.readFileSync(fresh,'utf8'),await snapshot(w));
    check('已打开文件后新建，中文输入、标题与列表续写、代码块、保存不覆盖旧文件');
    await w.keyboard.insertText('草稿');
    await w.waitForSelector('#unsaved:not([hidden])');
    await wait(600);
    const draftsDir=path.join(tmp.profile,'Recovery');
    assert(fs.readdirSync(draftsDir).length>=1);
    await answers([1]);
    await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).close(),w._studioWinId);await wait(300);
    assert(!w.isClosed());
    await answers([2]);await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).close(),w._studioWinId);await until(()=>w.isClosed());
    assert.equal(fs.readdirSync(draftsDir).length,0);
    check('草稿落盘、取消关闭、不保存退出、清理临时草稿');
    await p.bringToFront();
    await locator('#outline .tree-row').first().click();
    await p.keyboard.insertText('追加');
    await wait(150);
    const external='外部软件刚保存的内容';
    fs.writeFileSync(file,external);
    await answers([1]);
    await action('save');await wait(250);
    assert.equal(fs.readFileSync(file,'utf8'),external);
    await answers([1]);await action('files');
    await locator('#files .tree-row').filter({hasText:'另一份.md'}).click();
    await wait(200);
    assert((await snapshot()).includes('追加'));
    await answers([2]);await locator('#files .tree-row').filter({hasText:'另一份.md'}).click();
    await until(async()=>await snapshot()===fs.readFileSync(second,'utf8'));
    assert.equal(fs.readFileSync(file,'utf8'),external);
    check('外部冲突、侧边栏切换取消及切换文稿后路径正确');
    assert.deepEqual(errors,[]);
    console.log('Electron '+ctx.info.version+' · '+Math.round((Date.now()-start)/100)/10+' 秒');
  } catch (err) {
    console.log(await app.evaluate(()=>global.testDialog).catch(()=>null));
    console.log('窗口',await p.evaluate(()=>[document.body.dataset.view,document.querySelector('#toast')?.textContent,document.querySelector('#fileName')?.textContent]).catch(()=>null));
    await shot('failure').catch(()=>{});
    throw err;
  } finally {await cleanup();tmp.clear();}
}
suite().catch(e=>{console.error(e);process.exitCode=1;});
