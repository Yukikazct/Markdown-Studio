const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const iconv = require('iconv-lite');
const {Document, decode, encode, within} = require('../native/document');

function fixture(t, contents = '原文') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  t.after(() => fs.rmSync(folder, {recursive:true, force:true}));
  const file = path.join(folder, '第一份 笔记.md');
  fs.writeFileSync(file, contents);
  return {file, folder, second:path.join(folder,'新建.md')};
}

test('新建文档不继承上一份文档的路径，迟到的保存请求不能写入当前文档', t => {
  const {file, second} = fixture(t);
  const old = new Document({file}), fresh = new Document();
  assert.equal(fresh.file, null);
  assert.throws(() => fresh.save({id:fresh.id, text:'新稿'}), /位置/);
  assert.throws(() => old.save({id:fresh.id, text:'新稿'}), /切换/);
  fresh.save({id:fresh.id, text:'新稿', dest:second});
  assert.equal(fs.readFileSync(file,'utf8'),'原文');
  assert.equal(fs.readFileSync(second,'utf8'),'新稿');
});

test('逐字节保留 BOM、编码、混合换行、尾部空格及末尾换行', t => {
  const {file} = fixture(t);
  for (const encoding of ['utf8','utf16le','utf16be','gb18030','big5']) {
    const original = '# 標題  \r\n\r\n第一行\n第二行\r第三行\r\n';
    const options = {addBOM:encoding.startsWith('utf')};
    const bytes = iconv.encode(original, encoding, options);
    fs.writeFileSync(file,bytes);
    const doc = new Document({file,encoding:encoding==='big5'?encoding:undefined});
    assert.equal(doc.base.encoding,encoding);
    const mtime = fs.statSync(file).mtimeMs;
    doc.save({id:doc.id,text:doc.base.text});
    assert.equal(fs.statSync(file).mtimeMs, mtime);
    assert.deepEqual(fs.readFileSync(file),bytes);
    doc.save({id:doc.id,text:doc.base.text.replace('第一行','修改')});
    assert.deepEqual(fs.readFileSync(file),iconv.encode(original.replace('第一行','修改'),encoding,options));
  }
});

test('原文件被修改或移走后拒绝无提示覆盖，仍可另存', t => {
  const {file, second} = fixture(t);
  const doc = new Document({file});
  fs.writeFileSync(file,'外部修改');
  assert.throws(() => doc.save({id:doc.id,text:'内部修改'}), {code:'EXTERNAL_CHANGE'});
  assert.equal(fs.readFileSync(file,'utf8'),'外部修改');
  doc.save({id:doc.id,text:'内部修改',dest:second});
  assert.equal(fs.readFileSync(second,'utf8'),'内部修改');
  fs.unlinkSync(second);
  assert.throws(() => doc.save({id:doc.id,text:'再修改'}), {code:'EXTERNAL_CHANGE'});
  assert(!fs.existsSync(second));
});

test('拒绝二进制文本与原编码无法表示的新字符', () => {
  assert.throws(()=>decode(Buffer.from('abc\0xyz')),/二进制/);
  const base = decode(Buffer.from('abc'),'big5');
  assert.throws(()=>encode(base, '😃'),/原编码/);
  assert.equal(encode(base,'😃',true).toString(), '😃');
});

test('保存时保留符号链接，目录访问范围使用实际路径', t => {
  const {file,folder,second}=fixture(t);
  fs.symlinkSync(file,second);
  const doc = new Document({file:second});
  doc.save({id:doc.id,text:'新内容'});
  assert(fs.lstatSync(second).isSymbolicLink());
  assert.equal(fs.readFileSync(file,'utf8'),'新内容');
  const link=path.join(folder,'跳出链接');
  fs.symlinkSync(os.tmpdir(),link);
  assert.equal(within(folder,link),false);
  assert.equal(within(folder,second),true);
});


test('历史版本隔离文稿，仅保留最近十份，恢复不会覆盖原文件', t=>{
  const {file,folder,second}=fixture(t);
  const {Versions}=require('../native/versions');
  const history=new Versions(path.join(folder,'history'));
  const doc=new Document({file});
  for (let i=0;i<14;i++) {
    doc.save({text:'旧稿'+i,id:doc.id});
    history.remember(doc);
  }
  const list=history.list(file);
  assert.equal(list.length,10);
  assert.match(history.read(file,list[0].id),/^旧稿/);
  assert.throws(()=>history.read(second,list[0].id));
  history.clear(file);
  assert.deepEqual(history.list(file),[]);
  assert.equal(fs.readFileSync(file,'utf8'),'旧稿13');
});

test('文件树操作不会覆盖同名文件或写到根目录以外', t=>{
  const {file,folder}=fixture(t);
  const {manage}=require('../native/organize');
  const copy=manage(folder,{file,op:'duplicate',name:'副本'});
  assert.equal(fs.readFileSync(copy,'utf8'),'原文');
  assert.throws(()=>manage(folder,{file,op:'newFile',name:'副本.md'}), /同名/);
  assert.throws(()=>manage(folder,{file,op:'newFolder',name:'../上级'}));
  assert.throws(()=>manage(folder,{file:os.tmpdir(),op:'newFolder',name:'上级'}));
  const dir=manage(folder,{file,op:'newFolder',name:'读书'});
  const blank=manage(folder,{file:dir,op:'newFile',name:'旅程'});
  assert(fs.existsSync(blank));
  const renamed=manage(folder,{file:blank,op:'rename',name:'第一章'});
  assert(fs.existsSync(renamed));
  assert(!fs.existsSync(blank));
});

test('独立 UTF-8 副本保留混合行尾和尾部空格，源文稿仍按原编码保存', t=>{
  const raw='繁體中文  \r\n第一行\n第二行\r結尾';
  const bytes=iconv.encode(raw,'big5');
  const {file,second}=fixture(t,bytes);
  const source=new Document({file,encoding:'big5'}),copy=source.detachedCopy();
  assert.notEqual(source.id,copy.id);assert.equal(copy.file,null);
  copy.save({id:copy.id,text:source.base.text+' 📝',dest:second,asUtf8:true});
  assert.equal(fs.readFileSync(second,'utf8'),raw+' 📝');
  assert.equal(source.info().encoding,'Big5');assert.equal(copy.info().encoding,'UTF-8');
  assert.deepEqual(fs.readFileSync(file),bytes);
  assert.equal(source.changedOnDisk(),false);
});
