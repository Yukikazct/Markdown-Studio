const fs=require('node:fs');
const path=require('node:path');
const {launch,setup,appRoot}=require('./harness.cjs');
const assert=require('node:assert/strict');

const log=message=>console.log('✓',message);
const temporary=setup();
const packaged=process.env.STUDIO_BINARY;
const current=()=>launch({...temporary,packaged});
async function run() {
  const legacy=path.join(appRoot,'dist/mac-arm64/Markdown Studio.app/Contents/MacOS/Markdown Studio');
  const legacyText='上一份草稿\n\n未保存的 1.0 内容。';
  let old;
  if (fs.existsSync(legacy)) {
    old=await launch({...temporary,packaged:legacy});
    try {
      await old.page.waitForSelector('#editor');
      await old.page.evaluate(t=>localStorage.setItem('markdown-studio-draft',t),legacyText);
    } finally {await old.cleanup();}
  }
  const file=path.join(temporary.files,'升级测试.md'),original='# 来自 Finder\n\n文稿原文';
  fs.writeFileSync(file,original);
  const one=await launch({...temporary,packaged,file});
  try {
    const {page,app,register,action,snapshot}=one;
    await page.waitForSelector('.cm-content');
    if (!old) await page.evaluate(t=>localStorage.setItem('markdown-studio-draft',t),legacyText);
    assert.equal(await snapshot(),original);
    await action('recover');
    await page.waitForSelector('#modal[open]');
    const event=app.waitForEvent('window',{timeout:6000});
    await page.locator('.matches button').filter({hasText:'1.0'}).click();
    const copy=await register(await event);
    await copy.waitForSelector('.cm-content');
    assert.equal(await snapshot(copy),legacyText);
    assert.equal(await snapshot(),original);
    log('1.0 草稿以独立文稿恢复，Finder 文件没有被替换');
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:2});});
    await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).close(),copy._studioWinId);
    if (!copy.isClosed()) await copy.waitForEvent('close',{timeout:2500});
    assert(copy.isClosed());
    const tabEvent=app.waitForEvent('window',{timeout:5000});
    await action('newTab');
    const tab=await register(await tabEvent);
    await tab.waitForSelector('.cm-content');
    await tab.keyboard.insertText('标签页中的恢复测试');
    await tab.waitForTimeout(700);
    assert.equal(await snapshot(tab),'标签页中的恢复测试');
    assert.equal(await snapshot(),original);
    log('标签页文本隔离');
    await app.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});app.quit();});
    await page.waitForTimeout(250);
    assert(!tab.isClosed() && !page.isClosed());
    assert.equal(await snapshot(tab),'标签页中的恢复测试');
    log('退出时选择取消保留全部窗口与草稿');
    await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).destroy(),tab._studioWinId);
    await page.waitForTimeout(150);
    await action('recover');
    await page.waitForSelector('#modal[open]');
    const recovered=app.waitForEvent('window',{timeout:5000});
    await page.locator('.matches button').filter({hasNotText:'1.0'}).first().click();
    const draft=await register(await recovered);
    await draft.waitForSelector('.cm-content');
    assert.equal(await snapshot(draft),'标签页中的恢复测试');
    assert.equal(fs.readFileSync(file,'utf8'),original);
    log('意外关窗后从恢复目录取回未保存内容');
  } finally {await one.cleanup();}
  for (let n=0;n<2;n++) {
    const ctx=await current();
    const proc=ctx.app.process();
    try {
      const {page,app,snapshot}=ctx;
      await page.waitForSelector('.cm-content');
      await app.evaluate(({app},file)=>{app.emit('open-file',{preventDefault(){}},file);},file);
      await page.waitForFunction(s=>window.studioSnapshot()===s,original);
      assert.equal(await snapshot(),original);
      assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1);
      const another=path.join(temporary.files,'第二份.md');
      fs.writeFileSync(another,'# 第二份');
      const event=app.waitForEvent('window',{timeout:5000});
      await app.evaluate(({app},file)=>{app.emit('second-instance',{},['Markdown Studio',file],'/');},another);
      const other=await event;
      await other.waitForSelector('.cm-content');
      assert.equal(await snapshot(other),'# 第二份');
      await app.evaluate(({app},file)=>{app.emit('open-file',{preventDefault(){}},file);},file);
      await page.waitForTimeout(100);
      assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),2);
      assert.deepEqual(ctx.errors,[]);
      log('系统 open-file、第二个文件和重复打开第 '+(n+1)+' 轮');
    } finally {await ctx.app.close();}
    if (proc.exitCode===null && !proc.signalCode) await new Promise(resolve=>proc.once('exit',resolve));
    assert.equal(proc.exitCode,0);
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(temporary.clear);
