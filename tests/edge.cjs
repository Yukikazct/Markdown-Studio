const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,setup,appRoot}=require('./harness.cjs');

async function run() {
  const tmp=setup(),file=path.join(tmp.files,'特殊语法.md');
  const text=['没有标题的文稿。','','[跨行链接](https://example.org',' "这是标题")','',
    '![多行','说明](图像.png)','','**重点** 和 `行内代码`','',
    '| 左 | 右 |','| --- | --- |','| 甲 | 乙 |','','> $$x^2$$','','$$y^3\\label{eq:y}$$',''].join('\n');
  fs.writeFileSync(file,text);
  fs.writeFileSync(path.join(tmp.files,'图像.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2lsAAAAASUVORK5CYII=','base64'));
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {app,page:p,register,action,snapshot}=ctx;
  try {
    await p.waitForSelector('.cm-content');
    await p.waitForSelector('.live-block.Table');
    assert.equal(await snapshot(),text);
    await action('chapters');await p.locator('.look-up').fill('#9');
    await p.locator('.look-up').press('Enter');
    await p.waitForFunction(()=>document.querySelector('.cm-line.active-line')?.innerText.includes('重点'));
    assert.equal(await snapshot(),text);
    console.log('✓ 跨行链接与图片保留原文，没有标题的文件也能按行跳转');
    await action('mode','preview');
    await p.waitForSelector('#preview .tex mjx-container');
    assert.deepEqual(await p.locator('#preview .tex').evaluateAll(nodes=>nodes.map(x=>x.dataset.tex)),['x^2','y^3']);
    assert.equal(await p.locator('#preview .eq-number').innerText(),'(1)');
    await p.waitForFunction(()=>document.querySelector('#preview img')?.naturalWidth===1);
    await action('mode','writing');
    await p.waitForSelector('.live-block.Table');
    console.log('✓ 引用内公式和独立编号公式各自显示原文');
    const other=path.join(tmp.files,'后续.md');
    fs.writeFileSync(other,'# 保留新文稿\n');
    await p.locator('.live-block.Table td').first().click();
    await p.locator('.cell-editor').fill('尚未提交的编辑');
    assert((await snapshot()).includes('尚未提交的编辑'));
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:2});});
    await p.evaluate(file=>window.markdownStudio.request('openEntry',{file}),other);
    await p.waitForFunction(()=>window.studioSnapshot()==='# 保留新文稿\n');
    assert.equal(fs.readFileSync(file,'utf8'),text);
    console.log('✓ 表格编辑中选择放弃，下一份文稿和原文件均完整');
    const created=app.waitForEvent('window',{timeout:6000});
    await action('example');
    const copy=await register(await created);
    await copy.waitForSelector('.inline-image img');
    await copy.waitForFunction(()=>document.querySelector('.inline-image img')?.naturalWidth===1040);
    const source=fs.readFileSync(path.join(appRoot,'示例','读懂正态分布.md'),'utf8');
    assert.equal(await snapshot(copy),source);
    const sample=path.join(tmp.profile,'示例','读懂正态分布.md');
    assert.equal(fs.readFileSync(sample,'utf8'),source);
    console.log('✓ 帮助菜单中的图文示例可独立打开，原图加载成功');
    await copy.locator('.cm-content').focus();
    await copy.keyboard.press('Meta+ArrowDown');
    await copy.keyboard.insertText('第二个窗口有修改');
    await copy.waitForFunction(()=>window.studioSnapshot().includes('第二个窗口有修改'));
    await app.evaluate(({app,dialog})=>{
      dialog.showMessageBox=()=>new Promise(resolve=>{globalThis.confirmQuit=()=>resolve({response:2});});
      app.quit();
    });
    for(let i=0;i<70&&!await app.evaluate(()=>!!globalThis.confirmQuit);i++) await p.waitForTimeout(50);
    assert(await app.evaluate(()=>!!globalThis.confirmQuit));
    await p.bringToFront();
    await p.locator('.cm-content').focus();await p.keyboard.press('Meta+ArrowDown');
    await p.keyboard.insertText('退出确认期间的新内容');
    await p.waitForFunction(()=>window.studioSnapshot().includes('退出确认期间的新内容'));
    await app.evaluate(()=>globalThis.confirmQuit());
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('保留所有窗口'));
    assert(!copy.isClosed() && !p.isClosed());
    assert((await snapshot(p)).includes('退出确认期间的新内容'));
    assert.equal(fs.readFileSync(other,'utf8'),'# 保留新文稿\n');
    assert.equal(fs.readFileSync(sample,'utf8'),source);
    console.log('✓ 第二窗口确认退出时，第一窗口的新编辑不会被丢弃');
    assert.deepEqual(ctx.errors,[]);
  } finally {await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
