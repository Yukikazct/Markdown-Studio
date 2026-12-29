const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {setup,appRoot}=require('./harness.cjs');
const {desktopSuite}=require('./suite.cjs');

const version=process.argv[2]||require('../package.json').version;
const dist=path.join(appRoot,'dist',version);
const zip=path.join(dist,'Markdown Studio-'+version+'-arm64-mac.zip');
const dmg=path.join(dist,'Markdown Studio-'+version+'-arm64.dmg');
const tmp=setup();
const mount=path.join(tmp.base,'mount'),appName='Markdown Studio.app';
const raw=path.join(dist,'mac-arm64',appName);
const asarPath=path.join('Contents','Resources','app.asar');
const source=fs.readFileSync(path.join(raw,asarPath));
const verify=dir=>{
  execFileSync('/usr/bin/codesign',['--verify','--strict','--deep',dir],{stdio:'inherit'});
  const executable=path.join(dir,'Contents','MacOS','Markdown Studio');
  const arches=execFileSync('lipo',['-archs',executable],{encoding:'utf8'}).trim();
  assert.equal(arches,'arm64','安装包应为 Apple Silicon 原生应用');
  const file=path.join(dir,'Contents','Info.plist');
  const info=JSON.parse(execFileSync('plutil',['-convert','json','-o','-',file]));
  assert.equal(info.CFBundleIdentifier,'com.markdownstudio.app');
  assert.equal(info.CFBundleShortVersionString,version);
  assert(info.CFBundleDocumentTypes.some(row=>row.CFBundleTypeExtensions?.includes('md')));
  assert(fs.readFileSync(path.join(dir,asarPath)).equals(source));
  if (!version.startsWith('2.0.')) {
    const resources=path.join(dir,'Contents','Resources');
    assert(fs.readFileSync(path.join(resources,'LICENSE.txt')).equals(fs.readFileSync(path.join(appRoot,'LICENSE'))));
    const notices=fs.readFileSync(path.join(resources,'THIRD_PARTY_NOTICES.txt'),'utf8');
    for (const item of ['Third-party notices for mermaid','safer-buffer','mathjax','katex','@codemirror/view']) {
      assert(notices.includes(item),'缺少第三方声明 '+item);
    }
    for (const file of ['LICENSE.electron.txt','LICENSES.chromium.html']) assert(fs.statSync(path.join(resources,file)).size>0);
  }
};
try {
  if (version===require('../package.json').version) {
    const lock=require('../package-lock.json');
    assert.equal(lock.version,version);assert.equal(lock.packages[''].version,version);
    assert.equal(require('../package.json').license,'SEE LICENSE IN LICENSE');
    assert(fs.readFileSync(path.join(appRoot,'LICENSE'),'utf8').includes('SPDX-License-Identifier: LicenseRef-MITNC-1.1'));
  }
  verify(raw);
  execFileSync('hdiutil',['verify','-quiet',dmg],{stdio:'inherit'});
  execFileSync('hdiutil',['attach','-quiet','-nobrowse','-readonly','-mountpoint',mount,dmg],{stdio:'inherit'});
  try {
    verify(path.join(mount,appName));
    assert.equal(fs.readlinkSync(path.join(mount,'Applications')),'/Applications');
    console.log('✓ DMG 挂载、Applications 链接、签名、版本号和 Markdown 类型声明');
  } finally {execFileSync('hdiutil',['detach','-quiet',mount]);}
  execFileSync('ditto',['-x','-k',zip,tmp.base]);
  const app=path.join(tmp.base,appName);
  verify(app);
  console.log('✓ 解压 ZIP、签名、二进制资源一致');
  const env={...process.env,STUDIO_BINARY:path.join(app,'Contents/MacOS/Markdown Studio')};
  desktopSuite(version,env);
  const hashes=execFileSync('shasum',['-a','256',path.basename(zip),path.basename(dmg)],{cwd:dist});
  fs.writeFileSync(path.join(dist,'SHA256SUMS.txt'),hashes);
  execFileSync('shasum',['-a','256','-c','SHA256SUMS.txt'],{cwd:dist,stdio:'inherit'});
  console.log('✓ '+version+' 成品检查完成');
} finally {tmp.clear();}
