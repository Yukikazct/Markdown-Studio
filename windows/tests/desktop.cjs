'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {unzipSync,strFromU8}=require('fflate');
const {once}=require('node:events');
const {fixture,launch,until,delay,results}=require('./harness.cjs');
const {makeBook}=require('../../tests/book.cjs');
const iconv=require('iconv-lite');
const release=path.resolve(process.argv[2] || 'windows/build/x64/Release/Markdown Studio.exe');
const testHost=path.resolve(process.argv[3] || path.join(path.dirname(release),'StudioIntegration.exe'));
const elevated=process.env.STUDIO_ELEVATED_TESTS==='1';
const answer=(tmp,n)=>fs.writeFileSync(path.join(tmp.profile,'answer.txt'),String(n));
const exported=(tmp,type)=>path.join(tmp.output,'导出 测试.'+type);
const expectText=async (p,text)=>p.waitForFunction(s=>window.studioSnapshot().includes(s),text);
const plainName=async p=>p.locator('#fileName').textContent();
const normalized=file=>fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n');
const newPage=async(ctx,fn)=>{
  const pending=ctx.waitForEvent('page',{timeout:14000});
  await fn();
  const p=await pending;
  await p.waitForSelector('#editor[aria-busy="false"] .cm-content',{state:'attached',timeout:14000});
  return p;
};

async function suite(name,exe,setup,run) {
  const tmp=fixture();
  let instance;
  try {
    const files=await setup(tmp);
    instance=await launch(exe,tmp,files);
    await run(instance,tmp);
    assert.deepEqual(instance.errors,[]);
    assert(!fs.existsSync(path.join(tmp.profile,'alert.txt')), 'Unexpected native error dialog');
    console.log('✓ '+name+' ('+instance.loadMs+' ms to editor)');
  } catch(e) {
    console.error('× '+name);
    const alert=path.join(tmp.profile,'alert.txt');
    if (fs.existsSync(alert)) console.error(fs.readFileSync(alert,'utf8'));
    if (instance) {
      for (const p of instance.pages()) {
        console.error(await p.evaluate(()=>({
          title:document.getElementById('fileName')?.textContent,view:document.body.dataset.view,
          toast:document.querySelector('#toast')?.textContent,focus:document.activeElement?.className,
          dialog:document.querySelector('#modal[open]')?.className,message:document.querySelector('.word-message,.submit-message')?.textContent
        })).catch(()=>{}));
      }
      await instance.shot('failure').catch(()=>{});
    }
    throw e;
  } finally {
    if (instance) await instance.cleanup();
    if (process.env.STUDIO_KEEP_TESTS) console.log(tmp.profile); else await tmp.clear();
  }
}
async function smoke() {
  await suite((elevated?'Integration host':'Release EXE')+' • onboarding, file dispatch, tabs, safe close',elevated?testHost:release,()=>[],async(t,tmp)=>{
    const {page:p,ctx,pages,request,snapshot}=t;
    assert.equal(await plainName(p),'开始');
    assert.equal(await p.locator('#startPage [data-template]').count(),8);
    assert.equal(await snapshot(),'');
    const example=await newPage(ctx,()=>p.locator('#startPage [data-action=courseExample]').click());
    await example.waitForSelector('#modal.submission[open]');
    assert.match(await example.locator('.preview-stats').textContent(),/4 个可编辑公式/);
    assert.equal(await example.locator('.check-list button').count(),0);
    assert.equal(await snapshot(),'');
    await example.keyboard.press('Escape');
    await request('close',null,example).catch(()=>{});
    await until(()=>pages().length===1,'close student sample');
    const help=await newPage(ctx,()=>request('manual'));
    assert.match(await snapshot(help),/Ctrl\+S/);
    assert.match(await snapshot(help),/Ctrl\+Alt\+W/);
    assert.match(await snapshot(help),/Word 和 PDF 可直接导出/);
    assert.doesNotMatch(await snapshot(help),/[⌘⇧⌥]/);
    await request('close',null,help).catch(()=>{});
    await until(()=>pages().length===1,'close help');
    const openAgain=file=>{
      const second=spawnSync(release,['--user-data-dir='+tmp.profile,file],{timeout:9000,windowsHide:true});
      assert.equal(second.status,0,'second instance should hand off the file');
    };
    openAgain(tmp.file);
    await expectText(p,'读懂正态分布');
    await p.waitForFunction(()=>document.getElementById('fileName').textContent.endsWith('.md'));
    assert.equal(await snapshot(),normalized(tmp.file));
    openAgain(tmp.file);
    await delay(300);
    assert.equal(pages().length,1);
    const next=path.join(tmp.files,'另一个 标题.md');
    fs.writeFileSync(next,'# 新文档\r\n\r\n第二段\r\n');
    const second=await newPage(ctx,()=>openAgain(next));
    assert.equal(await snapshot(second),'# 新文档\n\n第二段\n');
    await request('close',null,second).catch(()=>{});
    await until(()=>pages().length===1,'closing second tab');
    assert.equal(await snapshot(),normalized(tmp.file));
    await request('close').catch(()=>{});
    await until(()=>t.child.exitCode!==null,'application exit');
    assert.equal(t.child.exitCode,0);
  });
}
async function templates() {
  await suite('Student templates • privacy, shortcuts, recent files and new tabs',testHost,()=>[],async (t,tmp)=>{
    const {page:p,ctx,request,snapshot,action}=t;
    await p.waitForSelector('.start-empty');
    await t.windowShot('home');
    await p.locator('[data-template="lab"]').click();
    await p.locator('[name="title"]').fill('用单摆测量重力加速度');
    await p.locator('[name="course"]').fill('大学物理实验');
    await p.locator('[name="name"]').fill('示例同学');
    await p.locator('[name="student"]').fill('00012345');
    assert(await p.locator('.template-inputs label').evaluateAll(fields=>fields.every(label=>
      label.querySelector('input').getBoundingClientRect().right<=label.getBoundingClientRect().right+1)));
    await t.windowShot('template');
    await p.locator('#accept').click();
    await expectText(p,'误差分析');
    assert.equal(await plainName(p),'用单摆测量重力加速度');
    assert.match(await snapshot(),/00012345/);
    await p.waitForFunction(()=>document.getElementById('saveStatus').textContent==='已暂存草稿');
    await action('nextField');
    await p.keyboard.insertText('测量重力加速度。');
    await expectText(p,'测量重力加速度。');
    assert.doesNotMatch(await snapshot(),/写清要测量的量/);
    await action('save');
    await until(()=>fs.existsSync(exported(tmp,'md')),'save template');
    const content=normalized(exported(tmp,'md'));
    assert.equal(content,await snapshot());
    assert.doesNotMatch(normalized(path.join(tmp.profile,'preferences.json')),/示例同学|00012345/);
    const home=await newPage(ctx,()=>request('home'));
    await home.waitForSelector('.start-recent strong');
    await action('theme','dark',home);
    await home.waitForSelector('body.dark');
    await t.windowShot('home-dark',home);
    await home.locator('.clear-recent').click();
    await home.locator('#accept').click();
    await home.waitForSelector('.start-empty');
    assert.deepEqual(await request('recent',null,home),[]);
    assert.equal(normalized(exported(tmp,'md')),content);
    await home.locator('#startPage [data-action="new"]').click();
    await home.waitForSelector('.cm-content');
    assert.equal(await snapshot(home),'');
    assert.equal(await snapshot(p),content);
  });
}
async function handoff(plain) {
  // Start both actual release EXEs, including on elevated build agents where
  // WebView2 does not honor environment overrides for browser debugging.
  const exe=plain?path.join(path.dirname(release),'Markdown Studio Native.exe'):release;
  const tmp=fixture();
  const args=['--user-data-dir='+tmp.profile];
  const child=spawn(exe,[...args,tmp.file],{windowsHide:true,stdio:'ignore'});
  const stopped=once(child,'exit');
  try {
    const prefs=path.join(tmp.profile,'preferences.json');
    const recent=()=>JSON.parse(fs.readFileSync(prefs,'utf8')).recent.map(file=>path.normalize(file));
    await until(()=>recent()[0]===tmp.file,'application startup',25000);
    const extra=path.join(tmp.files,'第二篇.md');
    fs.writeFileSync(extra,'# Markdown Studio Native\n\n一篇独立文稿。');
    const again=spawnSync(exe,[...args,extra],{windowsHide:true,timeout:9000});
    assert.equal(again.status,0);
    const opened=await until(()=>{const items=recent();return items.length===2 && items;},'second-launch file handoff');
    assert.deepEqual(opened,[extra,tmp.file]);
    assert.equal(child.exitCode,null);
    if (plain) assert(!fs.existsSync(path.join(tmp.profile,'WebView2')),'Native build created a browser profile');
    else assert(fs.existsSync(path.join(tmp.profile,'WebView2','EBWebView')),'Missing full editor browser profile');
    assert.equal(normalized(extra),'# Markdown Studio Native\n\n一篇独立文稿。');
    console.log(plain?'✓ Native release EXE • file handoff without WebView2':'✓ Full release EXE • WebView2 startup and file handoff');
  } finally {
    if (child.exitCode===null) child.kill();
    await stopped;
    await tmp.clear();
  }
}
async function academic() {
  await suite('Offline renderer • tables, cross-references, diagrams, search, export',testHost,t=>[t.file],async(t,tmp)=>{
    const {page:p,action,shot,snapshot,request}=t;
    const original=normalized(tmp.file);
    await p.waitForSelector('.FormulaBlock mjx-container svg');
    assert.equal(await p.locator('.eq-number').first().innerText(),'(1)');
    await shot('writing');
    await t.windowShot('windows-writing');
    await action('mode','preview');
    await p.waitForSelector('#preview .diagram svg');
    assert.deepEqual(await p.locator('#preview .eq-number').allInnerTexts(),['(1)','(2)']);
    assert.equal(await p.locator('#preview img').evaluate(im=>im.naturalWidth),1040);
    assert.equal(await p.locator('#preview .math-error').count(),0);
    await action('find');
    await p.locator('#readerFind input').fill('得了 85 分 和 78 分');
    await p.waitForFunction(()=>document.querySelector('#readerFind small')?.textContent==='1 / 1');
    await p.keyboard.press('Escape');
    await p.locator('#outline .tree-row').filter({hasText:'曲线下的面积'}).click();
    await shot('reading');
    await action('theme','blue');
    await p.waitForSelector('body[data-theme=blue]');
    await shot('night');
    await t.windowShot('windows-night');
    await action('theme','light');
    await action('mode','split');
    await p.waitForSelector('.cm-editor.source');
    await p.locator('#outline .tree-row').filter({hasText:'曲线下的面积'}).click();
    await p.mouse.move(3,3);
    await shot('split');
    await t.windowShot('windows-split');
    const which=spawnSync('where.exe',['pandoc.exe'],{windowsHide:true});
    const types=['html','txt','pdf','png','docx',...(which.status===0?['epub','odt','tex']:[])];
    if (types.length===5) console.log('  Pandoc not installed, skipping optional converters.');
    for (const type of types) {
      const file=exported(tmp,type);
      await action('export',type);
      await until(async()=>{
        if (fs.existsSync(file) && fs.statSync(file).size) return true;
        const message=await p.locator('#toast').textContent();
        if (message && !/正在准备导出|已导出/.test(message)) throw Error(message);
      },'export '+type,30000);
      await p.waitForFunction(ext=>document.querySelector('#toast').textContent.includes('测试.'+ext),type);
      const data=fs.readFileSync(file);
      fs.copyFileSync(file,path.join(results,'sample.'+type));
      if (type==='html') {
        assert.match(data.toString(),/data:image\/svg\+xml;base64,/);
        assert.doesNotMatch(data.toString(),/mdstudio\.invalid|studio-image:|<script/);
      } else if (type==='txt') {
        assert.match(data.toString(),/曲线下的面积/);
        assert.doesNotMatch(data.toString(),/## 曲线/);
      } else if (type==='pdf') assert.equal(data.subarray(0,5).toString(),'%PDF-');
      else if (type==='png') {
        assert.equal(data.subarray(1,4).toString(),'PNG');
        assert.equal(data.readUInt32BE(16),1000);
        assert(data.readUInt32BE(20)>1300);
      } else if (type==='tex') assert.match(data.toString(),/\\begin\{document\}/);
      else {
        assert.equal(data.subarray(0,2).toString(),'PK');
        if (type==='docx') {
          const xml=strFromU8(unzipSync(data)['word/document.xml']);
          assert.match(xml,/<m:oMath>/);
          assert.match(xml,/读懂正态分布/);
          assert.doesNotMatch(xml,/flowchart LR/);
          assert((xml.match(/<w:drawing>/g)||[]).length>=2);
        }
      }
      console.log('  '+type.padEnd(5)+data.length+' bytes');
    }
    assert.equal(await snapshot(),original);
    const matches=await request('search',{query:'标准分数',fullText:true});
    assert(matches.length>1 && matches.every(e=>e.line>0));
    await action('saveAs');
    const dest=exported(tmp,'md');
    await until(()=>fs.existsSync(dest),'cross-directory Save As');
    await expectText(p,'导出%20测试.assets/正态分布.svg');
    assert.deepEqual(fs.readFileSync(path.join(tmp.output,'导出 测试.assets','正态分布.svg')),fs.readFileSync(path.join(tmp.files,'正态分布.svg')));
    assert.equal(normalized(tmp.file),original);
    assert.equal(await snapshot(),normalized(dest));
  });
}
async function typing() {
  await suite('Editing • IME composition, Markdown, file protection, recovery',testHost,tmp=>{
    tmp.empty=path.join(tmp.files,'练习.md');
    fs.writeFileSync(tmp.empty,'');
    return [tmp.empty];
  },async(t,tmp)=>{
    const {page:p,action,request,snapshot,ctx}=t;
    await p.locator('.cm-content').focus();
    await p.keyboard.type('# ');
    // Verify the prefix separately before beginning the real IME composition.
    await p.waitForFunction(()=>window.studioSnapshot()==='# ');
    const cdp=await ctx.newCDPSession(p);
    const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    await compose('zhong');await compose("zhong'wen");
    await cdp.send('Input.insertText',{text:'中文'});
    await p.keyboard.insertText('输入法');
    assert.equal(await snapshot(),'# 中文输入法');
    await p.keyboard.press('Enter');
    await p.keyboard.type('$$');
    await p.keyboard.press('Enter');
    await p.keyboard.type('a^2+b^2=c^2');
    await p.waitForSelector('.math-edit-preview svg');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.FormulaBlock mjx-container svg');
    await action('table');
    await p.locator('#accept').click();
    await p.locator('.live-block td').first().click();
    await p.locator('.cell-editor').fill('样本');
    await p.keyboard.press('Tab');
    await p.locator('.cell-editor').fill('列 B');
    assert.match(await snapshot(),/样本 \| 列 B/);
    await action('save');
    await until(()=>normalized(tmp.empty).includes('列 B'),'save pending table contents');
    const base=normalized(tmp.empty);
    assert.equal(base,await snapshot());
    assert(fs.readFileSync(tmp.empty,'utf8').includes('\r\n'));
    await action('mode','source');
    await p.waitForSelector('.cm-editor.source');
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('\n\n## 新章节\n\n保留草稿内容');
    await expectText(p,'保留草稿内容');
    const key=await p.evaluate(()=>window.studioSaveData().id);
    const draft=path.join(tmp.profile,'Recovery',key+'.json');
    await until(()=>fs.existsSync(draft),'draft created');
    assert.match(JSON.parse(fs.readFileSync(draft,'utf8')).text,/保留草稿内容/);
    assert.equal(normalized(tmp.empty),base);
    fs.writeFileSync(tmp.empty,'外部修改');
    await action('activated');
    await p.locator('#diskChange').click();
    await p.waitForSelector('.revision-view .added');
    assert.equal(await p.locator('.revision-view .removed').first().textContent(),'外部修改');
    await p.locator('.revision-tabs .before').click();
    assert.equal(await p.locator('.revision-view').textContent(),'外部修改');
    await p.keyboard.press('Escape');
    assert.match(await snapshot(),/保留草稿内容/);
    const conflict=await p.evaluate(()=>window.markdownStudio.request('save',{...window.studioSaveData(),automatic:true}));
    assert(conflict.value.conflict);
    answer(tmp,1);
    await action('save');
    await until(()=>fs.existsSync(path.join(tmp.profile,'question.txt')),'conflict prompt');
    assert.equal(normalized(tmp.empty),'外部修改');
    answer(tmp,2);
    await action('save');
    await until(()=>normalized(tmp.empty).includes('保留草稿内容'),'explicit override');
    await until(()=>!fs.existsSync(draft),'discard draft after save');
    const versions=await request('versions');
    assert.equal(versions.length,2);
    await assert.rejects(()=>request('versionText','../preferences'));
    await action('versions');
    await p.waitForSelector('.revision-view .added');
    await p.locator('.revision-list button').last().click();
    await p.waitForFunction(()=>document.querySelector('.revision-info')?.textContent.includes('删除 0 行'));
    await t.shot('revisions');
    await p.locator('.revision-list button').first().click();
    await p.waitForSelector('.revision-view .removed');
    const old=await newPage(ctx,()=>p.locator('.open-copy').click());
    assert.equal(await snapshot(old),'外部修改');
    answer(tmp,1);
    await request('close',null,old).catch(()=>{});
    await until(()=>t.pages().length===1,'close detached copy');
    await action('mode','split');
    await p.waitForSelector('#preview h2');
    await p.locator('.cm-content').focus();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('未保存的新内容');
    await p.waitForFunction(()=>document.querySelector('#preview').innerText.includes('未保存的新内容'));
    const unsaved=await snapshot();
    answer(tmp,2);
    await request('close').catch(()=>{});
    await until(()=>!fs.existsSync(path.join(tmp.profile,'answer.txt')),'cancel close');
    assert.equal(await snapshot(),unsaved);
    await action('save');
    await until(()=>normalized(tmp.empty)===unsaved,'save after canceled close');
  });
}
async function recovery() {
  await suite('Recovery • discard, save a copy, automatic save, settings',testHost,tmp=>{
    tmp.key='87f69433-b74d-4230-83af-81319f93805d';
    tmp.draft=path.join(tmp.profile,'Recovery',tmp.key+'.json');
    fs.mkdirSync(path.dirname(tmp.draft));
    tmp.restored='# 恢复的草稿\n\n未完成的段落';
    fs.writeFileSync(tmp.draft,JSON.stringify({date:Date.now(),name:'恢复测试.md',path:tmp.file,text:tmp.restored}));
    fs.writeFileSync(path.join(tmp.profile,'preferences.json'),JSON.stringify({prefs:{autoSave:true,theme:'paper'}}));
    return [tmp.file];
  },async (t,tmp)=>{
    const {ctx,request,snapshot,action}=t;
    const base=normalized(tmp.file);
    const get=()=>newPage(ctx,()=>request('restore',tmp.key));
    assert.equal((await request('drafts')).length,1);
    await action('recover');
    await t.page.waitForFunction(()=>document.querySelector('.revision-view')?.textContent.includes('未完成的段落'));
    const first=await newPage(ctx,()=>t.page.locator('.open-copy').click());
    assert.equal(await snapshot(first),tmp.restored);
    assert.deepEqual(await request('drafts'),[]);
    answer(tmp,1);
    await request('close',null,first).catch(()=>{});
    await until(()=>t.pages().length===1,'discard recovery copy');
    assert(fs.existsSync(tmp.draft),'Original draft must survive discarding a recovery tab');
    const restored=await get();
    await restored.waitForSelector('body[data-theme=paper]');
    await action('save',null,restored);
    const output=exported(tmp,'md');
    await until(()=>fs.existsSync(output) && !fs.existsSync(tmp.draft),'finish recovery after successful save');
    assert.equal(normalized(output),tmp.restored);
    assert.equal(normalized(tmp.file),base);
    await restored.locator('.cm-content').focus();
    await restored.keyboard.press('Control+End');
    await restored.keyboard.insertText('，已续写。');
    await until(()=>normalized(output).endsWith('，已续写。'),'autosave after recovery');
    assert.deepEqual(await request('drafts'),[]);
    assert.equal(normalized(tmp.file),base);
    await action('settings',null,restored);
    await restored.locator('[name="rememberRecent"]').uncheck();
    await restored.locator('#accept').click();
    await until(async()=>!(await request('recent',null,restored)).length,'clear private history');
    assert.equal(normalized(tmp.file),base);
  });
}
async function crash() {
  const tmp=fixture();
  let app;
  try {
    fs.writeFileSync(tmp.file,'# 已保存的初稿\r\n\r\n不应改变');
    const config=path.join(tmp.profile,'preferences.json');
    fs.writeFileSync(config,'{"prefs":{"theme":23,"remote":"true","autoSave":"true","size":-1},"recent":[false]}');
    app=await launch(testHost,tmp,[tmp.file]);
    assert(fs.readdirSync(tmp.profile).some(name=>name.startsWith('preferences-damaged-')));
    await app.page.locator('.cm-content').focus();
    await app.page.keyboard.press('Control+End');
    await app.page.keyboard.insertText('\n\n断电前的最后一段 📝');
    const text=await app.snapshot();
    await app.page.waitForFunction(()=>document.querySelector('#saveStatus').textContent==='已暂存草稿');
    app.child.kill();
    await app.cleanup();
    app=null;
    assert.equal(normalized(tmp.file),'# 已保存的初稿\n\n不应改变');
    app=await launch(testHost,tmp,[tmp.file]);
    const rows=await app.request('drafts');
    assert.equal(rows.length,1);
    assert.equal(await app.request('draftText',rows[0].id),text);
    const copy=await newPage(app.ctx,()=>app.request('restore',rows[0].id));
    assert.equal(await app.snapshot(copy),text);
    await app.action('save',null,copy);
    await until(()=>fs.existsSync(exported(tmp,'md')),'save after unexpected termination');
    assert.equal(normalized(exported(tmp,'md')),text);
    assert.equal(normalized(tmp.file),'# 已保存的初稿\n\n不应改变');
    assert.deepEqual(app.errors,[]);
    console.log('✓ Hard process exit • damaged preferences, acknowledged draft, restart and restore');
  } finally {
    if (app) await app.cleanup();
    await tmp.clear();
  }
}
async function clipboard() {
  await suite('Paste • rich text, embedded image bytes and safe remote defaults',testHost,tmp=>{
    tmp.paste=path.join(tmp.files,'粘贴样本.md');
    fs.writeFileSync(tmp.paste,'');
    return [tmp.paste];
  },async (t,tmp)=>{
    const {page:p,action,snapshot}=t;
    await p.locator('.cm-content').focus();
    await p.evaluate(()=>{
      const data=new DataTransfer();
      data.setData('text/html','<p><strong>加粗文字</strong></p><script>window.badPaste=true</script>');
      data.setData('text/plain','加粗文字');
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    });
    await expectText(p,'**加粗文字**');
    assert.doesNotMatch(await snapshot(),/script|badPaste/);
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=';
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.evaluate(src=>{
      const data=new DataTransfer();
      const bytes=Uint8Array.from(atob(src),c=>c.charCodeAt(0));
      data.items.add(new File([bytes],'截图.png',{type:'image/png'}));
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    },png);
    await expectText(p,'粘贴样本.assets/');
    const folder=path.join(tmp.files,'粘贴样本.assets');
    const [image]=fs.readdirSync(folder);
    assert.equal(fs.readFileSync(path.join(folder,image)).toString('base64'),png);
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('\n\n![远程](https://example.invalid/test.png)\n\n<script>window.badPaste=true</script>');
    await action('save');
    await until(()=>normalized(tmp.paste).includes('example.invalid'),'save pasted Markdown');
    assert.equal(normalized(tmp.paste),await snapshot());
    await action('mode','preview');
    await p.waitForSelector('#preview img');
    assert.equal(await p.locator('#preview img[src^="https://example.invalid"]').count(),0);
    assert.equal(await p.locator('#preview script').count(),0);
    assert(!(await p.evaluate(()=>window.badPaste)));
  });
}
async function encoding() {
  await suite('Traditional Chinese • Big5 reread and byte preservation',testHost,tmp=>{
    tmp.trad=path.join(tmp.files,'繁體中文.md');
    tmp.text='# 繁體中文\r\n\r\n晚安，今天是星期五。  \n尾行\r';
    tmp.bytes=iconv.encode(tmp.text,'big5');
    fs.writeFileSync(tmp.trad,tmp.bytes);
    return [tmp.trad];
  },async(t,tmp)=>{
    const {page:p,snapshot,action,request}=t;
    const id=await p.evaluate(()=>window.studioSaveData().id);
    await request('reopenEncoding',{id,encoding:'big5'});
    await expectText(p,'繁體中文');
    assert.equal(await snapshot(),tmp.text.replace(/\r\n?/g,'\n'));
    assert.equal(await p.locator('#encoding').innerText(),'Big5');
    await action('save');
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已保存'));
    assert.deepEqual(fs.readFileSync(tmp.trad),tmp.bytes);
    await action('mode','source');
    await p.waitForSelector('.cm-editor.source');
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('🙂');
    await action('save');
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('UTF-8'));
    assert.deepEqual(fs.readFileSync(tmp.trad),tmp.bytes);
    await action('saveUtf8');
    await until(()=>fs.existsSync(exported(tmp,'md')),'save UTF8');
    assert.equal(fs.readFileSync(exported(tmp,'md'),'utf8'),tmp.text+'🙂');
  });
}
async function book() {
  await suite('Long document • 2,401 headings, virtual outline, synchronized preview',testHost,tmp=>{
    tmp.book=path.join(tmp.files,'长文.md');
    tmp.source=makeBook(1200);
    fs.writeFileSync(tmp.book,tmp.source);
    return [tmp.book];
  },async(t,tmp)=>{
    const {page:p,action,snapshot}=t;
    assert.equal(await snapshot(),tmp.source);
    await p.waitForFunction(()=>document.querySelector('#outline .tree-row')?.getAttribute('aria-setsize')==='2401');
    assert(await p.locator('#outline .tree-row').count()<150);
    await action('mode','split');
    await p.waitForFunction(()=>document.querySelectorAll('#preview h2').length===1200,null,{timeout:40000});
    await action('jump',{line:3});
    await delay(150);
    await p.locator('.cm-content').focus();
    await p.keyboard.press('End');
    await p.keyboard.insertText('测试更新');
    await p.waitForFunction(()=>document.querySelector('#preview').textContent.includes('测试更新'),null,{timeout:16000});
    assert((await snapshot()).includes('测试更新'));
  });
}
(async()=>{
  const native=()=>suite('Windows RichEdit • offline input, undo, file save, tabs',testHost,()=>[],async(t,tmp)=>{
    await t.action('testNative');
    assert.equal(fs.readFileSync(path.join(tmp.profile,'native.done'),'utf8'),'ok');
    fs.copyFileSync(path.join(tmp.profile,'native.bmp'),path.join(results,'native.bmp'));
  });
  // The integration host records native startup dialogs without blocking CI.
  const cases={templates,smoke,standalone:()=>handoff(true),full:()=>handoff(false),native,academic,...require('./student.cjs').cases(suite,testHost),typing,recovery,crash,clipboard,encoding,book};
  for (const [name,fn] of Object.entries(cases))
    if (!process.env.STUDIO_CASE || process.env.STUDIO_CASE.split(',').includes(name)) await fn();
})().catch(error=>{console.error(error);process.exitCode=1;});
