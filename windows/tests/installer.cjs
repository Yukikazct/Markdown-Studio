'use strict';
// Same staging, replacement, rollback and removal as the release installer.
// This separate build omits *all* registry, shell association and shortcut writes.
const {execFileSync,spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {version}=require('../../package.json');
const root=path.resolve(__dirname,'../..');
const source=path.resolve(root,'dist',process.argv[2]||version,'windows');
const sdk=path.join(root,'windows/build/deps/nsis-bundle/windows');
const setup=path.join(root,'windows/build/setup-test.exe');
const payload=['Markdown Studio.exe','Markdown Studio Native.exe','使用说明.md','LICENSE.txt','THIRD_PARTY_NOTICES.txt'];
const installed=[...payload,'NSIS-LICENSE.txt','Uninstall.exe'];
const read=fs.readFileSync;
function compile() {
  execFileSync(path.join(sdk,'makensis.exe'),['/V2','/INPUTCHARSET','UTF8','/DSTUDIO_SETUP_TEST','/DVERSION='+version,
    '/DDIST='+source,'/DSIZE_KB=13000',path.join(root,'windows/installer.nsi')],
    {cwd:root,env:{...process.env,NSISDIR:sdk},windowsHide:true,stdio:'inherit'});
}
async function main() {
  compile();
  const base=fs.realpathSync(os.tmpdir());
  const dir=fs.mkdtempSync(path.join(base,'Markdown Studio 安装验证 '));
  const env={...process.env,STUDIO_SETUP_TEST_DIR:dir};
  const target=name=>path.join(dir,name);
  function run(file,success=true) {
    const child=spawnSync(file,['/S'],{cwd:base,env,windowsHide:true,timeout:25000,stdio:'ignore'});
    if (child.error) throw child.error;
    if (success) assert.equal(child.status,0,'setup status '+child.status);
    else assert.notEqual(child.status,0,'installer was expected to stop');
  }
  function validate() {
    for (const item of payload) assert(read(target(item)).equals(read(path.join(source,item))),item+' mismatch');
    for (const item of installed) assert(fs.statSync(target(item)).size>0);
    assert.equal(read(target('我的报告.md'),'utf8'),'用户文稿');
  }
  try {
    fs.writeFileSync(target('studio-test-only'),'sandbox');
    fs.writeFileSync(target('我的报告.md'),'用户文稿');
    run(setup);
    validate();
    const old=new Map();
    for (const item of installed) {
      if (item!=='Uninstall.exe') fs.writeFileSync(target(item),'旧版 '+item);
      old.set(item,read(target(item)));
    }
    const previous=()=>{for (const [item,bytes] of old) assert(read(target(item)).equals(bytes),'unexpected change to '+item);};
    const lock=fs.openSync(target(payload[1]),'r');
    try {run(setup,false);previous();} finally {fs.closeSync(lock);}
    fs.writeFileSync(target('simulate-interruption'),'test-only');
    run(setup,false);
    previous();
    fs.unlinkSync(target('simulate-interruption'));
    run(setup);
    validate();
    run(target('Uninstall.exe'));
    for (let n=0;n<120 && installed.some(item=>fs.existsSync(target(item)));n++) await delay(100);
    assert.deepEqual(fs.readdirSync(dir).sort(),['studio-test-only','我的报告.md'].sort());
    assert.equal(read(target('我的报告.md'),'utf8'),'用户文稿');
    console.log('✓ Isolated NSIS • install, file in use, interrupted update, rollback, upgrade, uninstall and user file preservation');
  } finally {
    if (path.dirname(fs.realpathSync(dir))!==base || !fs.existsSync(target('studio-test-only')))
      throw Error('Unexpected setup fixture location');
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
