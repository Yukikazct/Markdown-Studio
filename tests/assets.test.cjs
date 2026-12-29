'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {prepareAssets,ImageProblem}=require('../native/assets');
const {imageReferences}=require('../src/image-references.mjs');

function fixture(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'studio-assets-')));
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  const source=path.join(root,'课程'),backup=path.join(root,'备份');
  fs.mkdirSync(source);fs.mkdirSync(backup);
  const file=path.join(source,'课堂笔记.md'),dest=path.join(backup,'笔记副本.md');
  const ctx={doc:{file},root:source};
  const save=(text,refs=imageReferences(text))=>prepareAssets(ctx,dest,text,refs);
  fs.writeFileSync(path.join(source,'图.png'),'图片');
  fs.writeFileSync(file,'原文');
  return {root,source,backup,file,dest,ctx,save};
}
test('仅解析有效正文中的图片，排除脚本、注释、代码、外部地址与未使用定义',()=>{
  const text=['![一](图.png)','![普通](<图 1.svg>)','![引用][]','[引用]: 目录/图.png',
    '![短引用]','[短引用]: 引用.png','[空闲]: 不用.svg','[链接](网页.png)',
    '<img data-src="假.png" title="src=假.png" SRC = "真.png" />',
    '```\n![a](代码.png)\n```','`<img src="代码.png">`','    ![a](代码.png)',
    '<!-- <img src="注释.png"> -->','<pre><img src="例子.png"></pre>','$$![a](公式.png)$$',
    '![a](https://a.com/网.png)','![a](//a.com/网.png)','![a](data:image/png;base64,AAA)',
    '![a](file:///tmp/a.png)','![a](/tmp/a.png)','|图|\n|--|\n|![表](表.png)|'].join('\n\n');
  assert.deepEqual(imageReferences(text).map(r=>r.raw),['图.png','图 1.svg','目录/图.png','引用.png','真.png','表.png']);
});
test('共享引用式图片仅改写图像语法，不改变链接定义与标题',async t=>{
  const {backup,save}=fixture(t);
  const before='![图示][资源] 和 [下载][资源] 及 ![资源][]。'+'\n\n[资源]: 图.png "说明"';
  const plan=await save(before);
  assert.equal(plan.text,'![图示](笔记副本.assets/图.png "说明") 和 [下载][资源] 及 ![资源](笔记副本.assets/图.png "说明")。\n\n[资源]: 图.png "说明"');
  assert.deepEqual(fs.readdirSync(path.join(backup,'笔记副本.assets')),['图.png']);
});
test('同目录另存保持原样，跨目录取消或失败只清理本次创建的内容',async t=>{
  const {source,backup,ctx,save}=fixture(t);
  const text='![一](图.png) 和 ![二](./图.png)';
  const same=await prepareAssets(ctx,path.join(source,'别名.md'),text,imageReferences(text));
  assert.equal(same.text,text);assert.deepEqual(same.changes,[]);
  const dir=path.join(backup,'笔记副本.assets');
  const first=await save(text);
  assert.equal(first.changes.length,2);
  first.rollback();assert.deepEqual(fs.readdirSync(backup),[]);
  fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'图.png'),'旧图');
  const second=await save(text);
  assert.equal(second.text,'![一](笔记副本.assets/图-1.png) 和 ![二](笔记副本.assets/图-1.png)');
  second.rollback();assert.deepEqual(fs.readdirSync(dir),['图.png']);
  assert.equal(fs.readFileSync(path.join(dir,'图.png'),'utf8'),'旧图');
});
test('图片访问限制覆盖相对越界、源和目标符号链接及无效范围',async t=>{
  const {root,source,backup,save}=fixture(t);
  fs.writeFileSync(path.join(root,'外.png'),'不可读');
  fs.symlinkSync(path.join(root,'外.png'),path.join(source,'别名.png'));
  for(const url of ['../外.png','%2e%2e%2f外.png','别名.png','不存在.png','课堂笔记.md']){
    await assert.rejects(save('![图]('+url+')'),ImageProblem);
  }
  await assert.rejects(save('原文',[{from:0,to:1,raw:'图.png'}]),/位置/);
  assert.deepEqual(fs.readdirSync(backup),[]);
  fs.symlinkSync(source,path.join(backup,'笔记副本.assets'));
  await assert.rejects(save('![](图.png)'),/符号链接/);
  assert.deepEqual(fs.readdirSync(backup),['笔记副本.assets']);
  assert.equal(fs.readFileSync(path.join(source,'图.png'),'utf8'),'图片');
});
