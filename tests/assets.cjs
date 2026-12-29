'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,setup,appRoot}=require('./harness.cjs');

async function run(){
  const tmp=setup(),file=path.join(tmp.files,'数学分析.md');
  const dir=path.join(tmp.base,'备份 目录'),dest=path.join(dir,'副本 #1.md'),assets=path.join(dir,'副本 #1.assets');
  const image=fs.readFileSync(path.join(appRoot,'示例','正态分布.svg'));
  for(const folder of ['甲','乙']){
    fs.mkdirSync(path.join(tmp.files,folder));
    fs.writeFileSync(path.join(tmp.files,folder,'图 1.svg'),Buffer.concat([image,Buffer.from('<!--'+folder+'-->')]));
  }
  fs.writeFileSync(path.join(tmp.files,'图(2)#.svg'),image);
  fs.writeFileSync(path.join(tmp.files,'不用.svg'),image);
  fs.mkdirSync(assets,{recursive:true});
  fs.writeFileSync(path.join(assets,'图 1.svg'),'保留');
  const external=['![网页](https://example.org/image.png)','`![代码](失效.svg)`','```md\n<img src="不要复制.svg">\n```',
    '![内嵌](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2lsAAAAASUVORK5CYII=)',
    '[普通链接](不用.svg)','[未用]: 不用.svg'];
  const source=['# 图册','![一](甲/图%201.svg "标题")','![重复](<甲/图 1.svg>)','![二][第二张]','[第二张]: 乙/图%201.svg',
    '<img alt="三" src="图%282%29%23.svg">',...external].join('\n\n')+'\n';
  fs.writeFileSync(file,source);
  let ctx=await launch({...tmp,file,packaged:process.env.STUDIO_BINARY});
  const choose=(filePath,response=0)=>ctx.app.evaluate(({dialog},{filePath,response})=>{
    globalThis.assetPrompt=null;
    dialog.showSaveDialog=async()=>({filePath,canceled:false});
    dialog.showMessageBox=async(_win,options)=>{globalThis.assetPrompt=options;return {response};};
  },{filePath,response});
  try{
    await ctx.page.waitForSelector('.cm-content');
    // A directory cannot be replaced by the Markdown document. Resources must roll back.
    const invalid=path.join(dir,'失败.md');
    fs.mkdirSync(invalid);
    await choose(invalid);
    const failed=await ctx.page.evaluate(()=>window.markdownStudio.request('save',{...window.studioSaveData(),saveAs:true}));
    assert.match(failed.error,/普通文件/);
    assert(!fs.existsSync(path.join(dir,'失败.assets')));
    assert(!fs.readdirSync(dir).some(name=>name.startsWith('.studio-')));
    assert.equal(await ctx.snapshot(),source);assert.equal(fs.readFileSync(file,'utf8'),source);
    console.log('✓ 文稿落盘失败时回滚新图片和临时目录');
    const concurrent=path.join(dir,'保存中.md');
    await ctx.app.evaluate(({dialog},filePath)=>{
      dialog.showSaveDialog=()=>new Promise(resolve=>{
        globalThis.finishSheet=()=>resolve({filePath,canceled:false});
      });
    },concurrent);
    await ctx.page.evaluate(()=>{window.pendingResult=window.markdownStudio.request('save',{...window.studioSaveData(),saveAs:true});});
    for (let i=0;i<40 && !await ctx.app.evaluate(()=>!!globalThis.finishSheet);i++)await ctx.page.waitForTimeout(30);
    await ctx.page.keyboard.press('Meta+ArrowDown');
    await ctx.page.keyboard.insertText('临时新增内容');
    await ctx.app.evaluate(()=>globalThis.finishSheet());
    assert.match((await ctx.page.evaluate(()=>window.pendingResult)).error,/新编辑/);
    assert(!fs.existsSync(concurrent));assert(!fs.existsSync(path.join(dir,'保存中.assets')));
    assert((await ctx.snapshot()).endsWith('临时新增内容'));
    await ctx.page.keyboard.press('Meta+z');await ctx.page.waitForFunction(text=>window.studioSnapshot()===text,source);
    console.log('✓ 另存期间继续编辑时保留新内容并回滚图片');
    await choose(dest);
    await ctx.action('saveAs');
    await ctx.page.waitForFunction(name=>document.querySelector('#fileName').textContent===name,path.basename(dest));
    const saved=fs.readFileSync(dest,'utf8');
    assert.equal(fs.readdirSync(assets).length,4,'三个实际引用的图片，不覆盖已有同名图片');
    assert.equal(fs.readFileSync(path.join(assets,'图 1.svg'),'utf8'),'保留');
    for(const token of external)assert(saved.includes(token),token);
    assert.equal(await ctx.snapshot(),saved);
    assert.equal(fs.readFileSync(file,'utf8'),source);
    assert(saved.includes('标题')&&!saved.includes('甲/图')&&!saved.includes('乙/图'));
    assert(await ctx.page.locator('#unsaved').isHidden());
    await ctx.page.waitForFunction(()=>[...document.querySelectorAll('#editor img')].filter(img=>img.naturalWidth===1040).length===4);
    await ctx.action('mode','preview');
    await ctx.page.waitForFunction(()=>[...document.querySelectorAll('#preview img')].filter(img=>img.naturalWidth===1040).length===4);
    assert.deepEqual(ctx.errors,[]);
    await ctx.cleanup();
    const moved=path.join(tmp.base,'移动后');
    fs.renameSync(dir,moved);
    ctx=await launch({...tmp,file:path.join(moved,path.basename(dest)),packaged:process.env.STUDIO_BINARY});
    await ctx.page.waitForFunction(()=>[...document.querySelectorAll('#preview img')].filter(img=>img.naturalWidth===1040).length===4);
    console.log('✓ 跨目录另存和移动后图片正常，重复引用去重，同名图片避让，代码/网络/内嵌内容保留');
    await ctx.action('mode','source');
    await ctx.page.waitForSelector('.cm-content');
    await ctx.page.keyboard.press('Meta+ArrowDown');
    await ctx.page.keyboard.insertText('\n\n![缺失](找不到.png)\n');
    const dirty=await ctx.snapshot(),fallback=path.join(tmp.base,'仅保存原文.md');
    await choose(fallback);await ctx.action('saveAs');await ctx.page.waitForTimeout(300);
    assert(!fs.existsSync(fallback));assert.equal(await ctx.snapshot(),dirty);
    assert.match(await ctx.app.evaluate(()=>globalThis.assetPrompt?.detail||''),/找不到/);
    await choose(fallback,1);await ctx.action('saveAs');
    await ctx.page.waitForFunction(()=>document.querySelector('#fileName').textContent==='仅保存原文.md');
    assert.equal(fs.readFileSync(fallback,'utf8'),dirty);
    assert(!fs.existsSync(path.join(tmp.base,'仅保存原文.assets')));
    assert.equal(fs.readFileSync(file,'utf8'),source);
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ 缺失图片时默认取消，明确选择后只保存原文');
  }finally{await ctx.cleanup();tmp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
