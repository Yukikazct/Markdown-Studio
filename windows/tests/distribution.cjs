'use strict';
// Check the actual deliverables without installing anything or changing file associations.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {version}=require('../../package.json');
const root=path.resolve(__dirname,'../..');
const dest=path.join(root,'dist',version,'windows');
const exe='Markdown Studio.exe';
const name='Markdown-Studio-'+version+'-win-x64';
const zip=name+'.zip',setup=name+'-setup.exe';
const light='Markdown Studio Native.exe';
const files=[exe,light,'LICENSE.txt','THIRD_PARTY_NOTICES.txt','使用说明.md'];
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const run=(file,args,env={})=>execFileSync(file,args,{windowsHide:true,stdio:'inherit',env:{...process.env,...env}});
function sevenZip() {
  if (process.env.STUDIO_7Z) return process.env.STUDIO_7Z;
  const dirs=[process.env.ProgramFiles && path.join(process.env.ProgramFiles,'7-Zip'),...process.env.PATH.split(';')];
  return dirs.filter(p=>p && path.isAbsolute(p)).map(p=>path.join(p,'7z.exe')).find(p=>fs.existsSync(p));
}
function validate(dir) {
  for (const file of files)
    assert.equal(hash(path.join(dir,file)),hash(path.join(dest,file)),file+' changed while packaging');
  for (const file of fs.readdirSync(dir))
    assert.doesNotMatch(file,/^Studio(Integration|Tests)\.exe$/i,'A test host must never ship');
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'Markdown Studio packages - '));
try {
  const sums=fs.readFileSync(path.join(dest,'SHA256SUMS.txt'),'utf8').trim().split(/\r?\n/);
  assert.deepEqual(sums,[exe,light,zip,setup].map(f=>hash(path.join(dest,f))+'  '+f));
  const buffer=fs.readFileSync(path.join(dest,exe));
  const pe=buffer.readUInt32LE(60);
  assert.equal(buffer.toString('ascii',0,2),'MZ');
  assert.equal(buffer.readUInt32LE(pe),0x4550);
  assert.equal(buffer.readUInt16LE(pe+4),0x8664,'Expected a 64-bit x86 application');
  assert.equal(buffer.readUInt16LE(pe+24+68),2,'Expected Windows GUI subsystem');
  assert(!buffer.includes(Buffer.from('command.json')),'Do not ship the integration test harness');
  const portable=path.join(temp,'免安装版');
  fs.mkdirSync(portable);
  assert(fs.readFileSync(path.join(dest,zip)).includes(Buffer.from('使用说明.md','utf8')),'Non-UTF8 file name in ZIP');
  run('tar.exe',['-xf',path.join(dest,zip),'-C',portable]);
  assert.deepEqual(fs.readdirSync(portable).sort(),[...files].sort());
  validate(portable);
  console.log('✓ Release metadata, SHA-256, ZIP payload and UTF-8 file names');
  const seven=sevenZip();
  if (seven) {
    const unpacked=path.join(temp,'安装版');
    run(seven,['x','-y','-bso0','-bsp0',path.join(dest,setup),'-o'+unpacked]);
    validate(unpacked);
    assert(fs.statSync(path.join(unpacked,'NSIS-LICENSE.txt')).size>0);
    console.log('✓ Installer payload, application bytes and license files');
  } else console.log('  7-Zip unavailable, skipping optional NSIS payload extraction.');
  run(process.execPath,[path.join(__dirname,'desktop.cjs'),path.join(portable,exe)],{STUDIO_CASE:'smoke,standalone'});
} finally {
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:250});
}
