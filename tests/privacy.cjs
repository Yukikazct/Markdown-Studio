'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,setup}=require('./harness.cjs');

async function run() {
  const tmp=setup(),file=path.join(tmp.files,'读书笔记.md');
  const text=['# 读书笔记','','只分享这一段。','','这是未选中的私人段落。','',
    '开头**加粗字**和[网站](https://example.org)及`代码`。','','再来一段 $x^2$ 结束。','',
    '| 左 | 右 |','| --- | --- |','| 选中单元格 | 隐私 |','','$$y^3$$',''].join('\n');
  fs.writeFileSync(file,text);
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {app,page:p,action,snapshot}=ctx;
  const copies=()=>app.evaluate(()=>globalThis.copies);
  async function copy(name='复制为 Markdown',empty=false) {
    const before=await copies();
    await p.evaluate(()=>{document.querySelector('#toast').hidden=true;});
    await app.evaluate(({Menu},name)=>{
      const item=Menu.getApplicationMenu().items.find(i=>i.label==='编辑').submenu.items.find(i=>i.label===name);
      if(!item)throw Error('未找到菜单项 '+name);
      item.click();
    },name);
    await p.waitForSelector('#toast:not([hidden])');
    const after=await copies();
    if (empty) {
      assert.deepEqual(after,before,'无可靠选区时不得写剪贴板');
      assert.match(await p.innerText('#toast'),/选/);
    } else assert.equal(after.length,before.length+1);
    return after.at(-1);
  }
  async function select(selector,offset,endSelector=selector,end) {
    await p.evaluate(({selector,offset,endSelector,end})=>{
      const a=document.querySelector(selector),b=document.querySelector(endSelector);
      const r=document.createRange(),s=getSelection();
      if (offset==null) r.selectNodeContents(a);
      else {r.setStart(a.firstChild,offset);r.setEnd(b.lastChild,end);}
      s.removeAllRanges();s.addRange(r);
    },{selector,offset,endSelector,end});
  }
  try {
    await p.waitForSelector('.cm-content');
    assert(await app.evaluate(({clipboard})=>{
      globalThis.copies=['原剪贴板内容'];
      const mock=text=>globalThis.copies.push(text);
      clipboard.writeText=mock;
      return clipboard.writeText===mock;
    }));
    await action('mode','preview');
    await p.waitForSelector('#preview .tex mjx-container');
    await select('#preview p');
    assert.equal(await copy(),'只分享这一段。');
    const html=await copy('复制为 HTML');
    assert.match(html,/只分享这一段/);assert.doesNotMatch(html,/私人|隐私|读书笔记/);
    await select('#preview strong',1,'#preview strong',3);
    assert.equal(await copy(),'**粗字**');
    await select('#preview strong',1,'#preview p:nth-of-type(4)',2);
    const mixed=await copy();
    for(const part of ['**粗字**','[网站](https://example.org)','`代码`','再来一段','$x^2$',' 结']) assert(mixed.includes(part),mixed);
    assert.doesNotMatch(mixed,/开头|加粗|束|私人|隐私|读书笔记/);
    const marked=await copy('复制为 HTML');
    assert.match(marked,/<strong>粗字<\/strong>/);assert.match(marked,/href="https:\/\/example.org"/);
    assert.match(marked,/<code>代码<\/code>/);assert.match(marked,/x\^2/);
    assert.doesNotMatch(marked,/开头|加粗|束|私人|隐私|读书笔记|mjx-|<svg|data-line/);
    await select('#preview .tex-block');assert.match(await copy(),/^\$\$\s*y\^3\s*\$\$$/);
    await p.evaluate(()=>{
      const r=document.createRange(),s=getSelection(),n=document.querySelector('#preview .tex mjx-container svg');
      r.selectNode(n.querySelector('path'));s.removeAllRanges();s.addRange(r);
    });
    await copy('复制为 Markdown',true);
    await p.evaluate(()=>getSelection().removeAllRanges());
    await copy('复制为 HTML',true);
    assert.equal(await copy('复制全文为 Markdown'),text);
    assert.match(await copy('复制全文为 HTML'),/未选中的私人段落/);
    console.log('✓ 阅读模式按实际范围复制跨段样式和完整公式，拒绝残缺公式及空选区，全文命令独立');
    for (const mode of ['writing','source','split']) {
      await action('mode',mode);await p.waitForSelector('body[data-view='+mode+'] .cm-content');
      await p.locator('.cm-content').focus();
      await action('jump',{line:3});await p.waitForTimeout(80);
      await p.keyboard.press('Shift+ArrowRight');await p.keyboard.press('Shift+ArrowRight');
      assert.equal(await copy(),'只分',mode);
      const markup=await copy('复制为 HTML');assert.match(markup,/只分/);assert.doesNotMatch(markup,/享|笔记|私人/);
      if(mode==='split'){
        await select('#preview p');assert.equal(await copy(),'只分享这一段。');
        await p.evaluate(()=>getSelection().removeAllRanges());
        await copy('复制为 HTML',true);
      }
      await p.locator('.cm-content').focus();await p.keyboard.press('ArrowRight');
      await copy('复制为 Markdown',true);
    }
    await action('mode','writing');
    await p.locator('.live-block.Table td').first().click();
    await p.locator('.cell-editor').fill('公开内容秘密');
    await p.locator('.cell-editor').evaluate(el=>el.setSelectionRange(0,4));
    assert.equal(await copy(),'公开内容');
    assert.doesNotMatch(await copy('复制为 HTML'),/秘密|隐私|私人/);
    assert.equal(await copy('复制全文为 Markdown'),await snapshot());
    await p.locator('.cell-editor').evaluate(el=>el.setSelectionRange(1,1));
    await copy('复制为 HTML',true);
    await p.keyboard.press('Escape');
    await action('find');await p.locator('.finder input').first().fill('私人');
    await copy('复制为 Markdown',true);
    assert.equal(fs.readFileSync(file,'utf8'),text);
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ 写作、源码、分栏、表格和查找框均无选区外正文，测试不碰系统剪贴板');
  } finally {await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
