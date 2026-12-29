'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setup,launch,appRoot}=require('./harness.cjs');

async function run(){
  const tmp=setup(),file=path.join(tmp.files,'分栏.md');
  const text=['# 标题','[TOC]','## 第二节','正文内容。','保留 **样式**、$x^2$。','![配图](图.svg)',
    '```mermaid\ngraph LR\n A --> B\n```','脚注[^a]','[^a]: 内容'].join('\n\n');
  fs.copyFileSync(path.join(appRoot,'示例','正态分布.svg'),path.join(tmp.files,'图.svg'));
  fs.writeFileSync(file,text);
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {page:p,action}=ctx;
  try{
    await p.waitForSelector('.cm-content');
    await action('mode','split');
    await p.waitForSelector('#preview .diagram svg');
    await p.waitForSelector('#preview .tex mjx-container');
    await p.evaluate(()=>{
      window.untouched=['h1','.tex mjx-container','img','.diagram svg','.footnotes'].map(sel=>document.querySelector('#preview '+sel));
    });
    await action('jump',{line:7});
    await p.keyboard.insertText('更新');
    await p.waitForFunction(()=>document.querySelector('#preview')?.textContent.includes('更新正文内容'));
    assert(await p.evaluate(()=>untouched.every(node=>node?.isConnected)),'普通正文修改时应保留标题、公式、图片、图表和脚注节点');
    await p.keyboard.insertText('**加粗**');await p.keyboard.insertText('与`代码`');
    await p.waitForFunction(()=>document.querySelector('#preview strong')?.textContent==='加粗');
    assert(await p.evaluate(()=>untouched.every(node=>node?.isConnected)));
    await action('jump',{line:5});await p.keyboard.press('End');await p.keyboard.press('Meta+ArrowRight');await p.keyboard.insertText('新标题');
    await p.waitForFunction(()=>document.querySelector('#preview .toc')?.textContent.includes('新标题'));
    await p.waitForSelector('#preview .diagram svg');
    await action('jump',{line:7});await p.keyboard.insertText('> ');
    await p.waitForSelector('#preview blockquote');
    await p.keyboard.press('Meta+z');
    await p.waitForFunction(()=>!document.querySelector('#preview blockquote'));
    assert.equal(fs.readFileSync(file,'utf8'),text);assert.deepEqual(ctx.errors,[]);
    console.log('✓ 普通段落局部更新，保留未变节点，标题、目录和结构变化及撤销正确');
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
