'use strict';
const fs=require('node:fs');
const path=require('node:path');
const iconv=require('iconv-lite');
const assert=require('node:assert/strict');
const {setup,launch}=require('./harness.cjs');

async function run(){
  const tmp=setup(),file=path.join(tmp.files,'繁體中文.md'),copy=path.join(tmp.files,'另存.md');
  const original='# 繁體中文\r\n\r\n晚安，今天是星期五。  \n尾行\r';
  const normalized=original.replace(/\r\n?/g,'\n');
  const bytes=iconv.encode(original,'big5');
  fs.writeFileSync(file,bytes);
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {page:p,action,app,snapshot}=ctx;
  async function menu(label){
    await app.evaluate(async({Menu,dialog},{file,label})=>{
      dialog.showOpenDialog=async()=>({filePaths:[file],canceled:false});
      const group=Menu.getApplicationMenu().items.find(i=>i.label==='文件').submenu.items.find(i=>i.label==='指定编码打开');
      await group.submenu.items.find(i=>i.label===label).click();
    },{file,label});
  }
  const choose=async label=>{
    await p.click('#encoding');await p.locator('#pop button').getByText(label,{exact:true}).click();
  };
  const prompt=async(response,filePath)=>app.evaluate(({dialog},{response,filePath})=>{
    globalThis.lastPrompt=null;
    dialog.showMessageBox=async(_win,options)=>{globalThis.lastPrompt=options.buttons;return {response}};
    dialog.showSaveDialog=async()=>({filePath,canceled:!filePath});
  },{response,filePath});
  const waitText=text=>p.waitForFunction(t=>window.studioSnapshot()===t,text);
  try{
    await p.waitForSelector('.cm-content');
    assert.notEqual(await snapshot(),normalized);
    await menu('Big5');await p.waitForTimeout(200);
    assert.equal(await snapshot(),normalized);
    assert.equal(app.windows().length,1);
    assert.equal(await p.innerText('#encoding'),'Big5');
    await action('save');await p.waitForSelector('#toast:not([hidden])');
    assert.deepEqual(fs.readFileSync(file),bytes);
    console.log('✓ 已打开的 Big5 文稿同窗口重读，未修改时字节、混合行尾和空格完全保留');
    await choose('GB18030 / GBK');
    await p.waitForFunction(()=>document.querySelector('#encoding').textContent==='GB18030');
    await p.keyboard.press('Meta+ArrowDown');await p.keyboard.insertText('未保存🍎');
    const changed=await snapshot();assert(changed.includes('未保存🍎'));
    await prompt(0);await choose('Big5');await p.waitForTimeout(120);
    assert.equal(await snapshot(),changed);assert(!await p.locator('#unsaved').isHidden());
    assert.deepEqual(await app.evaluate(()=>globalThis.lastPrompt),['取消','另存 UTF-8 副本…','放弃修改并重读']);
    await prompt(2);await choose('UTF-8');
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('编码'));
    assert.equal(await snapshot(),changed);
    assert.equal(await app.evaluate(()=>globalThis.lastPrompt),null);
    await prompt(1);await menu('Big5');assert.equal(await snapshot(),changed);
    await prompt(1,file);await menu('Big5');assert.equal(await snapshot(),changed);
    assert.deepEqual(fs.readFileSync(file),bytes);
    await prompt(1,copy);await menu('Big5');await waitText(normalized);
    const savedCopy=fs.readFileSync(copy,'utf8');
    assert.equal(savedCopy.replace(/\r\n?/g,'\n'),changed);
    assert.deepEqual(savedCopy.match(/\r\n|[\r\n]/g),original.match(/\r\n|[\r\n]/g));
    assert.deepEqual(fs.readFileSync(file),bytes);
    assert.equal(await p.innerText('#fileName'),path.basename(file));
    assert(await p.locator('#unsaved').isHidden());
    await p.keyboard.press('Meta+ArrowDown');await p.keyboard.insertText('放弃');
    await prompt(2);await choose('Big5');await waitText(normalized);
    assert.deepEqual(fs.readFileSync(file),bytes);
    console.log('✓ 取消、取消另存、拒绝覆盖原稿、解码失败、安全另存与放弃重读');
    for (const [codec,bom,label] of [['utf8',true,'UTF-8 BOM'],['utf16le',true,'UTF-16 LE'],['utf16be',true,'UTF-16 BE'],['gb18030',false,'GB18030'],['utf8',false,'UTF-8']]) {
      const next=path.join(tmp.files,label+'.md');
      const source=iconv.encode(original,codec,{addBOM:bom});
      fs.writeFileSync(next,source);
      await p.evaluate(file=>window.markdownStudio.request('openEntry',{file}),next);
      await p.waitForFunction(label=>document.querySelector('#encoding').textContent===label,label);
      await waitText(normalized);
      await p.evaluate(()=>document.querySelector('#toast').hidden=true);
      await action('save');await p.waitForSelector('#toast:not([hidden])');
      assert.deepEqual(fs.readFileSync(next),source);
    }
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ UTF-8、BOM、UTF-16 LE/BE、GB18030 原样保存');
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
