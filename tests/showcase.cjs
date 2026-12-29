'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setup,launch,appRoot,results}=require('./harness.cjs');
const version=require('../package.json').version;

async function run(){
  const tmp=setup(),out=path.join(results,version,'screens');
  fs.mkdirSync(out,{recursive:true});
  fs.cpSync(path.join(appRoot,'示例'),tmp.files,{recursive:true});
  const file=path.join(tmp.files,'读懂正态分布.md'),before=fs.readFileSync(file);
  const packaged=path.join(appRoot,'dist',version,'mac-arm64/Markdown Studio.app/Contents/MacOS/Markdown Studio');
  const ctx=await launch({...tmp,file,packaged});
  const {page:p,app,action}=ctx;
  const capture=async name=>{
    await p.waitForTimeout(420);
    await p.screenshot({path:path.join(out,name+'.png'),scale:'css'});
  };
  try{
    assert.equal(ctx.info.version,version);
    await p.waitForSelector('.FormulaBlock mjx-container svg');
    await p.mouse.move(68,20);await capture('writing');
    await action('mode','preview');
    await p.waitForSelector('#preview .diagram svg');
    await action('jump',{anchor:'曲线下的面积'});
    await p.waitForFunction(()=>document.querySelector('#preview img')?.naturalWidth===1040);
    await capture('reading');
    await p.click('#encoding');await p.waitForSelector('#pop button[data-command="reopenEncoding"]');
    assert((await p.locator('#pop').boundingBox()).width<=240);
    await p.mouse.move(68,20);await capture('encoding');
    await p.keyboard.press('Escape');
    const win=await app.browserWindow(p);
    await win.evaluate(w=>w.setContentSize(1350,860));
    await action('mode','split');
    await p.waitForSelector('#preview .tex mjx-container');
    await action('jump',{anchor:'曲线下的面积'});
    await capture('split');
    assert.equal(await p.textContent('#chapterName'),'曲线下的面积');
    await win.evaluate(w=>w.setContentSize(590,570));
    await p.waitForTimeout(280);
    const footer=await p.evaluate(()=>{
      const status=document.querySelector('#status');
      const rect=status.getBoundingClientRect();
      return {room:rect.width,required:status.scrollWidth,encoding:document.querySelector('#encoding').getBoundingClientRect().right,
        count:document.querySelector('#count').getBoundingClientRect().right};
    });
    console.log('最小窗口状态栏',footer);
    assert(footer.required<=footer.room+1);
    assert.equal(await ctx.snapshot(),before.toString().replace(/\r\n?/g,'\n'));
    assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(ctx.errors,[]);
    console.log('✓ 已保存 '+version+' 实际运行截图',out);
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
