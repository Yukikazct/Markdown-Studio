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

    const mixed=path.join(tmp.files,'混排.md');
    const prefix=['# 实验笔记','## 第一节','![示意图](配图.svg)','$$\\frac{a}{b}$$',
      '```mermaid\ngraph TD\n A --> B\n```','| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |','- 观察\n- 记录','## 实验记录'];
    const paragraphs=Array.from({length:70},(_,i)=>'第'+(i+1)+'次实验。'+('采集样本，核对图表并保存数据。').repeat(4));
    const content=[...prefix,...paragraphs].join('\n\n');
    fs.writeFileSync(mixed,content);
    const q=ctx.page,move=ctx.action;
    await q.evaluate(file=>window.markdownStudio.request('openEntry',{file}),mixed);
    await q.waitForSelector('#preview .math-block mjx-container');
    await q.waitForSelector('#preview .diagram svg');
    assert(await q.evaluate(()=>['img','li','table','tr','.code-block','.math-block'].every(sel=>
      document.querySelector('#preview '+sel)?.closest('[data-line]'))));
    const row=content.slice(0,content.indexOf('第28次实验')).split('\n').length;
    await move('jump',{line:row});await q.waitForTimeout(300);
    for(const mode of ['source','writing','split','preview']){
      await move('mode',mode);await q.waitForTimeout(380);
      if(mode!=='preview') assert(await visible('.cm-line','第28次实验'),mode);
      if(mode==='preview'||mode==='split') assert(await visible('#preview p','第28次实验'),mode);
    }
    // Simulate late intrinsic dimensions after the actual local engines finish.
    const shift=()=>q.evaluate(()=>{
      for(const sel of ['img','.math-block','.diagram']){
        const el=document.querySelector('#preview '+sel);
        el.style.marginBottom=(parseFloat(el.style.marginBottom||'0')+350)+'px';
      }
    });
    await shift();await q.waitForTimeout(250);
    assert(await visible('#preview p','第28次实验'),'异步布局校正');
    await q.locator('#reading').hover();
    await q.mouse.wheel(0,1300);await q.waitForTimeout(320);
    assert(!await visible('#preview p','第28次实验'),'主动滚动释放校正');
    await shift();await q.waitForTimeout(250);
    assert(!await visible('#preview p','第28次实验'),'后续布局不得跳回');
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ 同章内指定段落四模式可见，图像、公式与 Mermaid 布局变化后校正并响应主动滚动');
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
