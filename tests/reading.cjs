const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {launch,setup}=require('./harness.cjs');
const tmp=setup();
const profile=tmp.profile;
const file=path.join(tmp.files,'旅行笔记.md');
const fixture=Array.from({length:350},(_,i)=>'## 第 '+(i+1)+' 章  城市散步\n\n'+
  ('在街角等一束光落下。用50mm的镜头拍下路人经过的瞬间，回家后把照片和文字整理在一起。\n\n').repeat(3)+
  '### 随笔 '+(i+1)+'\n\n记录时间、地点和天气。\n\n').join('');
const base='# 漫游手记\n\n'+fixture;
const options={profile,file,packaged:process.env.STUDIO_BINARY};
const log=m=>console.log('✓',m);
async function run() {
  fs.writeFileSync(file,base);
  const c=await launch(options);
  const {page:p,action,shot,snapshot}=c;
  const loc=s=>p.locator(s);
  try {
    await p.waitForSelector('.cm-content');
    const env=await p.evaluate(()=>({
      auto:CSS.supports('text-autospace:normal'),
      value:getComputedStyle(document.querySelector('.cm-content')).textAutospace,
      nodes:document.querySelectorAll('#outline .tree-row').length,
      items:document.querySelector('#outline .tree-row')?.getAttribute('aria-setsize')
    }));
    console.log('排版与大纲',env);
    assert(env.nodes<100 && env.items==='701');
    assert(env.auto && env.value!=='no-autospace');
    await loc('#outline').hover();
    await action('jump',{anchor:'第-90-章-城市散步'});
    await p.waitForFunction(()=>document.querySelector('#chapterName').textContent.includes('第 90 章'));
    await p.waitForTimeout(320);
    assert((await loc('#outline .active').allTextContents()).some(text=>text.includes('第 90 章')),'鼠标停在大纲时，明确跳转也应显示高亮标题');
    await action('chapters');
    await loc('.look-up').fill('第 180 章');
    await loc('.look-up').press('Enter');
    await p.waitForFunction(()=>document.querySelector('#chapterName').innerText.includes('第 180 章'));
    await p.waitForTimeout(450);
    const active=loc('#outline .active');
    assert((await active.textContent()).includes('第 180 章'));
    const percent=parseInt(await loc('#percent').innerText());
    assert(percent>43 && percent<60);
    await action('bookmark');
    await p.waitForSelector('#outline .pin.pinned');
    await loc('#bookmarks').click();
    assert.equal(await loc('#outline .tree-row').count(),1);
    assert((await loc('#outline .tree-row').textContent()).includes('180'));
    await loc('#bookmarks').click();
    log('中英文间距、701 个标题的可视区大纲、章节快跳、书签筛选及阅读进度');
    await action('foldSection');
    await loc('.cm-foldPlaceholder').first().waitFor();
    assert.equal(await snapshot(),base);
    await shot('B-章节折叠');
    await action('expandSections');
    await p.waitForFunction(()=>!document.querySelector('.cm-foldPlaceholder'));
    await action('chapters');await loc('.look-up').fill('第 180 章');await loc('.look-up').press('Enter');
    await p.waitForTimeout(750);
    await shot('B-长文档');
    const position=await p.evaluate(()=>JSON.parse(localStorage.getItem('studio-reading-v1'))?.[0]);
    console.log('记录位置',position);
    assert(position?.position?.line>1500);
    assert.equal(position.position.section,'第-180-章-城市散步');
    assert.equal(await snapshot(),base);
    assert.deepEqual(c.errors,[]);
  } catch (e) {
    await shot('reading-failure');
    console.log(await p.evaluate(()=>[document.querySelector('#chapterName')?.textContent,document.querySelector('#outline .active')?.textContent,document.querySelector('#percent')?.textContent]));
    throw e;
  } finally {await c.app.close();}
  assert.equal(fs.readFileSync(file,'utf8'),base);
  fs.writeFileSync(file,base.replace('## 第 180 章','上一节新增内容。\n\n'.repeat(100)+'## 第 180 章'));
  const reopened=await launch(options);
  try {
    const q=reopened.page;
    await q.waitForSelector('.cm-content');
    await q.waitForTimeout(700);
    const state=await q.evaluate(()=>[document.querySelector('#chapterName').textContent,document.querySelector('.cm-scroller').scrollTop]);
    console.log('重开后的位置',state);
    assert(state[0].includes('第 180 章'));
    await q.locator('#bookmarks').click();
    assert.equal(await q.locator('#outline .tree-row').count(),1);
    assert((await q.locator('#outline .tree-row').innerText()).includes('第 180 章'));
    await q.locator('#bookmarks').click();
    await reopened.action('mode','preview');
    await q.waitForSelector('#preview h1');
    await reopened.action('chapters');await q.locator('.look-up').fill('第 222 章');
    await q.locator('.look-up').press('Enter');
    await q.waitForFunction(()=>document.querySelector('#chapterName').innerText.includes('第 222 章'));
    await q.waitForTimeout(500);
    await reopened.shot('B-阅读进度');
    await reopened.action('find');
    await q.locator('#readerFind input').fill('随笔 222');
    await q.waitForFunction(()=>document.querySelector('#readerFind small')?.textContent==='1 / 1');
    assert.equal(await q.evaluate(()=>document.body.dataset.view),'preview');
    assert.equal(await q.evaluate(()=>CSS.highlights.get('studio-current').size),1);
    await q.keyboard.press('Escape');
    assert.equal(await q.locator('#readerFind').count(),0);
    await reopened.action('chapters');await q.locator('.look-up').fill('第 222 章');
    await q.locator('.look-up').press('Enter');
    await q.waitForFunction(()=>document.querySelector('#chapterName').innerText.includes('第 222 章'));
    await q.waitForTimeout(500);
    log('折叠不改变文件，前文插入 100 段后仍可恢复章节和书签，阅读模式也支持快跳');
    assert.deepEqual(reopened.errors,[]);
  } finally {await reopened.app.close();}
  const preview=await launch(options);
  try {
    const r=preview.page;
    await r.waitForSelector('#preview h1');
    await r.waitForFunction(()=>document.querySelector('#chapterName').innerText.includes('第 222 章'));
    assert.equal(await r.evaluate(()=>document.body.dataset.view),'preview');
    assert(!(await r.locator('#toast').textContent()).includes('undefined'));
    assert.deepEqual(preview.errors,[]);
    log('直接重启进入阅读模式，保留第 222 章的位置');
  } finally {await preview.app.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(tmp.clear);
