'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setup,launch,appRoot,results}=require('./harness.cjs');

async function run() {
  const tmp=setup(),file=path.join(tmp.files,'旅行笔记.md');
  fs.copyFileSync(path.join(appRoot,'示例','正态分布.svg'),path.join(tmp.files,'配图.svg'));
  const sample='# 图文混排\n\n'+Array.from({length:40},(_,i)=>'## 第 '+(i+1)+' 章\n\n'+
    (i<12?'![插图](配图.svg)\n\n':'')+'记下一些沿途见闻，夹一张照片和一段短短的文字。\n\n对照行程地图，从南向北看。\n\n').join('');
  fs.writeFileSync(file,sample);
  let ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const chapter=()=>ctx.page.textContent('#chapterName');
  const visible=(selector,text)=>ctx.page.evaluate(({selector,text})=>{
    const pane=document.querySelector(selector.startsWith('#preview')?'#reading':'.cm-scroller').getBoundingClientRect();
    return [...document.querySelectorAll(selector)].some(el=>{
      const rect=el.getBoundingClientRect();
      return el.textContent.trim().includes(text)&&rect.top>=pane.top-3&&rect.top<pane.bottom&&rect.height;
    });
  },{selector,text});
  try{
    const {page:p,action}=ctx;
    await p.waitForSelector('.cm-content');
    await action('jump',{anchor:'第-24-章'});
    await p.waitForTimeout(650);
    assert.equal(await chapter(),'第 24 章');
    const trace=[];
    for(let i=0;i<20;i++){
      const mode=['preview','source','split','writing'][i%4];
      await action('mode',mode);
      await p.waitForSelector('body[data-view='+mode+']');
      await p.waitForTimeout(i===0?650:240);
      trace.push({mode,chapter:await chapter()});
      assert.equal(trace.at(-1).chapter,'第 24 章',JSON.stringify(trace));
      if(mode!=='preview')assert(await visible('.cm-line','第 24 章'),mode+' 编辑区');
      if(mode==='preview'||mode==='split')assert(await visible('#preview h2','第 24 章'),mode+' 预览区');
    }
    fs.writeFileSync(path.join(results,'switches-'+ctx.info.version+'.json'),JSON.stringify(trace,null,2));
    console.log('✓ 图文混排第 24 章连续切换 20 次，章节和正文位置不偏移');
    await action('mode','split');await p.waitForTimeout(300);
    await p.locator('#preview h2').nth(16).evaluate(el=>el.scrollIntoView({block:'start'}));
    await p.waitForTimeout(500);
    assert(await visible('.cm-line','第 17 章'));
    await p.locator('.cm-scroller').evaluate(el=>el.scrollTop+=600);
    await p.waitForTimeout(500);
    const current=await chapter();assert.notEqual(current,'第 17 章');
    const right=await p.evaluate(()=>{
      const top=document.querySelector('#reading').getBoundingClientRect().top;
      return [...document.querySelectorAll('#preview h2')].findLast(h=>h.getBoundingClientRect().top<=top+72)?.textContent;
    });
    assert.equal(right,current);
    await action('jump',{anchor:'第-24-章'});await p.waitForTimeout(420);
    await action('mode','preview');await p.waitForTimeout(650);
    assert.equal(await chapter(),'第 24 章');
    assert.deepEqual(ctx.errors,[]);
    await ctx.cleanup();
    ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
    await ctx.page.waitForFunction(()=>document.querySelector('#chapterName').textContent==='第 24 章');
    await ctx.page.waitForTimeout(520);assert.equal(await chapter(),'第 24 章');
    assert(await visible('#preview h2','第 24 章'));
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ 左右分栏双向定位，关闭再打开后恢复当前章节');
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
