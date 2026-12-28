const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {launch,setup} = require('./harness.cjs');

const until=async(fn,ms=6500)=>{
  const end=Date.now()+ms;
  while (!await fn()) { if(Date.now()>end)throw Error('超时 '+String(fn));await new Promise(r=>setTimeout(r,90)); }
};

async function run() {
  const tmp=setup(),file=path.join(tmp.files,'练习.md');
  fs.writeFileSync(file,'');
  const ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const {page:p,action,app,snapshot,shot,errors}=ctx;
  const loc=s=>p.locator(s);
  const text=t=>p.keyboard.insertText(t);
  const press=key=>p.keyboard.press(key);
  const wait=ms=>p.waitForTimeout(ms);
  const body=loc('.cm-content');
  try {
    await body.waitFor();
    await p.keyboard.type('# ');
    const cdp=await p.context().newCDPSession(p);
    const compose=async s=>{
      await cdp.send('Input.imeSetComposition',{text:s,selectionStart:s.length,selectionEnd:s.length});
    };
    await compose('zhong');await compose("zhong'wen");await cdp.send('Input.insertText',{text:'中文'});
    await text('输入法');
    assert.equal(await snapshot(),'# 中文输入法');
    await press('Enter');
    await p.keyboard.type('**');await compose('he');await cdp.send('Input.insertText',{text:'核心'});await p.keyboard.type('**');
    await text('内容和 $x^2$。');await press('Enter');
    console.log('✓ 拼音组合、中文标题和行内语法相邻时不会吞字');
    await p.keyboard.type('$$');await press('Enter');await p.keyboard.type('a^2+b^2=c^2');
    await loc('.math-edit-preview svg').waitFor();
    await press('Escape');
    await loc('.FormulaBlock mjx-container svg').waitFor();
    assert.equal(await snapshot(),'# 中文输入法\n\n**核心**内容和 $x^2$。\n\n$$\na^2+b^2=c^2\n$$\n\n');
    await action('gotoLine');
    await loc('[name="n"]').fill('9');await loc('#accept').click();await wait(100);
    await p.keyboard.type('| Header | Value |');await press('Enter');
    await loc('.cell-editor').waitFor();
    await text('名称');await press('Tab');await wait(100);await text('列 B');await press('Tab');await wait(150);
    assert((await snapshot()).includes('| 名称 | 列 B |'));
    assert.equal(await loc('table tr').count(),3);
    await press('Escape');
    console.log('✓ 键入公式围栏、表头生成表格、Tab 跨行和补行');
    await action('save');
    await until(()=>fs.readFileSync(file,'utf8').includes('列 B'));
    await action('mode','source');await loc('.cm-editor.source').waitFor();
    await press('Meta+ArrowDown');
    await text('\n\n## 图片\n\n');
    await action('mode','writing');await loc('.cm-editor.writing').waitFor();
    await p.evaluate(()=>{
      const data=new DataTransfer();
      const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2lsAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
      data.items.add(new File([bytes],'截图.png',{type:'image/png'}));
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    await until(async()=> (await snapshot()).includes('.assets/'));
    await until(async()=>await p.evaluate(()=>document.querySelector('.inline-image img')?.naturalWidth===1));
    const assets=path.join(tmp.files,'练习.assets');
    assert.equal(fs.readdirSync(assets).length,1);
    console.log('✓ 粘贴截图生成相对路径，校验实际图像加载');
    await press('Enter');
    await p.evaluate(()=>{
      const data=new DataTransfer();
      data.setData('text/html','<strong>带样式的文字</strong><script>window.__bad=true</script>');
      data.setData('text/plain','带样式的文字');
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    assert((await snapshot()).includes('**带样式的文字**'));
    assert.equal(await p.evaluate(()=>window.__bad),undefined);
    await action('settings');await loc('[name="autoSave"]').check();await loc('#accept').click();
    await wait(150);
    await press('Meta+ArrowDown');await text('自动保存检查');
    await until(()=>fs.readFileSync(file,'utf8').includes('自动保存检查'));
    console.log('✓ 富文本粘贴、已命名文稿自动保存');
    await action('versions');await loc('.matches button').first().waitFor();
    const openVersion=app.waitForEvent('window',{timeout:6000});
    await loc('.matches button').first().click();
    const copy=await openVersion;
    await copy.waitForSelector('.cm-editor');
    assert(!(await snapshot(copy)).includes('自动保存检查'));
    assert(fs.readFileSync(file,'utf8').includes('自动保存检查'));
    await (await app.browserWindow(copy)).evaluate(w=>w.destroy());
    await p.bringToFront();
    await action('files');
    const row=loc('#files .tree-row').filter({hasText:'练习.md'});
    await row.click({button:'right'});
    await loc('#pop [data-command="rename"]').click();
    await loc('[name="name"]').fill('测试改名.md');
    await loc('#accept').click();
    const renamed=path.join(tmp.files,'测试改名.md');
    await until(()=>fs.existsSync(renamed));
    await until(async()=>await loc('#fileName').textContent()==='测试改名.md');
    await body.focus();await press('Meta+ArrowDown');await text(' 末尾');
    await action('save');
    await until(()=>fs.readFileSync(renamed,'utf8').includes('末尾'));
    assert(!fs.existsSync(file));
    console.log('✓ 历史版本以副本打开、文件树右键改名后保存到新路径');
    await action('focusMode');await p.waitForSelector('body.focus-mode');
    await action('typewriter');await p.waitForSelector('body.typewriter');
    await shot('专注模式');
    assert(await p.evaluate(()=>{
      const el=document.querySelector('.cm-line.active-line');
      return el && Math.abs(el.getBoundingClientRect().top-innerHeight/2)<90;
    }),'打字机模式光标应居中');
    await action('focusMode');await action('typewriter');
    await action('sidebar');
    await (await app.browserWindow(p)).evaluate(w=>w.setSize(650,590));
    await wait(250);
    await action('theme','paper');
    await shot('小窗口');
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log('✓ 专注、打字机和小窗口');
  } catch(error) {
    console.log(JSON.stringify(await snapshot()).slice(-850));
    console.log(await loc('#toast').textContent());
    await shot('typing-failure');
    throw error;
  } finally {await ctx.cleanup();tmp.clear();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
