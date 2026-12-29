'use strict';
// Always run from the repository root. CMake generates an ordinary Visual Studio solution.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync, spawn} = require('node:child_process');
const {zipSync} = require('fflate');
const {version} = require('../package.json');
const signing = require('./sign.cjs');
process.chdir(path.join(__dirname, '..'));
const args = new Set(process.argv.slice(2));
const build = 'windows/build';
const web = build + '/web';
const native = build + '/x64';
const bin = native + '/Release/Markdown Studio.exe';
const light = native + '/Release/Markdown Studio Native.exe';
const run = (exe, ...args) => execFileSync(exe, args, {stdio:'inherit', windowsHide:true});
const ps = (...args) => run('powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args);
const read = file => fs.readFileSync(file, 'utf8');
const write = (file, content) => {
  if (!fs.existsSync(file) || read(file)!==content) fs.writeFileSync(file, content);
};
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function verifiedDownload(url, file, sha) {
  mkdir(path.dirname(file));
  if (fs.existsSync(file) && digest(file)===sha) return;
  run('curl.exe','-fsSL','--retry','3',url,'-o',file);
  if (digest(file)!==sha) throw Error(file+' 校验失败');
}
function dependency(id, release, sha) {
  const pkg = id+'.'+release+'.nupkg', zip = build+'/deps/'+pkg, dest = zip+'.files';
  verifiedDownload('https://api.nuget.org/v3-flatcontainer/'+id+'/'+release+'/'+pkg,zip,sha);
  if (!fs.existsSync(dest+'/.ok')) {
    fs.rmSync(dest,{recursive:true,force:true});
    run('tar.exe','-xf',zip,'-C',mkdir(dest));
    write(dest+'/.ok',sha);
  }
  return path.resolve(dest);
}
function mkdir(dir) { fs.mkdirSync(dir,{recursive:true}); return dir; }

function shortcuts(text) {
  // Convert only the bundled UI and onboarding text, never users' Markdown.
  return text.replace(/⌥\s*⌘\s*F/g,'Ctrl+H')
    .replace(/⌃\s*⌘\s*I/g,'Ctrl+Alt+I')
    .replace(/(?:[⇧⌥]\s*)*⌘\s*/g,m=>'Ctrl+'+(m.includes('⌥')?'Alt+':'')+(m.includes('⇧')?'Shift+':''))
    .replaceAll('Ctrl+单击','Ctrl + 单击').replaceAll('按住 Ctrl+点击','按住 Ctrl 点击')
    .replaceAll('⇧ ↩','Shift+Enter').replaceAll('Ctrl+↩','Ctrl+Enter')
    .replaceAll('访达','文件资源管理器').replaceAll('废纸篓','回收站')
    .replaceAll('独立窗口作为未命名副本','新标签页中作为未命名副本');
}
function resources(sdk,md4c) {
  run(process.execPath,'scripts/build.cjs','--windows');
  const html=shortcuts(read('renderer/index.html'))
    .replace('<title>', '<link rel="icon" href="data:,">\n  <title>')
    .replace('connect-src \'self\' studio-image:',"connect-src 'self'").replace('studio-image:',"'self'")
    .replace('src="build/app.js"', 'src="bridge.js" defer></script>\n  <script src="build/app.js"')
    .replace('</head>', '  <link href="windows.css" rel="stylesheet">\n</head>');
  write(web+'/index.html',html);
  write(web+'/app.js',shortcuts(read(web+'/app.js')));
  const help=shortcuts(read('assets/manual.md'))
    .replace('## 从一个标题开始',read('windows/course-help.md').trim()+'\n\n## 从一个标题开始')
    .replace('Word 等格式使用本机的 Pandoc。','Word 和 PDF 可直接导出。EPUB、ODT、LaTeX 及可选的第二种 Word 转换方式使用本机的 Pandoc。');
  write(web+'/manual.md',help);
  const {templates,draftText}=require('../src/templates.mjs');
  write(web+'/templates.json',JSON.stringify(templates.map(t=>({id:t.id,name:t.name,text:draftText(t)}))));
  const nativeNotices=read('windows/nlohmann.LICENSE.txt')+'\n\nMD4C 0.5.3\n'+read(md4c+'/LICENSE.md');
  write(web+'/NATIVE_NOTICES.txt',nativeNotices);
  write(web+'/THIRD_PARTY_NOTICES.txt',[
    read(web+'/THIRD_PARTY_NOTICES.txt'),nativeNotices,
    'Microsoft.Web.WebView2\n'+read(sdk+'/LICENSE.txt'),read(sdk+'/NOTICE.txt')
  ].join('\n\n---------------------------------------\n\n'));
  ps('-File','windows/icon.ps1');
  const files = [
    web+'/index.html','windows/web/bridge.js','renderer/article.css','renderer/styles.css','windows/web/windows.css',
    web+'/app.js',web+'/katex.min.css',web+'/mathjax.js',web+'/mermaid.js',
    web+'/manual.md','示例/读懂正态分布.md','示例/正态分布.svg','LICENSE',web+'/THIRD_PARTY_NOTICES.txt','windows/native.md',
    web+'/templates.json','示例/统计练习与排版演示.md'
  ];
  const line = (id,type,file) => id+' '+type+' "'+path.resolve(file).replaceAll('\\','/')+'"\n';
  // Windows resource IDs start at 101. Use UTF-8 to support non-ASCII build paths.
  const numbers=version.split('.').map(Number).concat(0).join(',');
  for (const standalone of [false,true]) {
    const rc=build+(standalone?'/native.rc':'/assets.rc');
    const product=standalone?'Markdown Studio Native':'Markdown Studio';
    write(rc,'#pragma code_page(65001)\n#include <winver.h>\n'+
      line(1,'ICON',build+'/studio.ico')+
      files.map((file,i)=>standalone && i<9?'':line(i+101,'RCDATA',standalone && i===13?web+'/NATIVE_NOTICES.txt':file)).join('')+
      read('windows/version.rc.in').replaceAll('@NUMBERS@',numbers).replaceAll('@VERSION@',version).replaceAll('Markdown Studio',product));
    // rc.exe does not track every RCDATA dependency in all VS generators.
    const now = new Date();
    fs.utimesSync(rc,now,now);
  }
}
function cmakePath() {
  const vswhere=path.join(process.env['ProgramFiles(x86)'],'Microsoft Visual Studio/Installer/vswhere.exe');
  if(fs.existsSync(vswhere)) {
    const root=execFileSync(vswhere,['-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-property','installationPath','-utf8'],{encoding:'utf8'}).trim();
    const exe=path.join(root,'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return 'cmake.exe';
}
function installer(dest,files) {
  const deps=mkdir(build+'/deps');
  const archive=deps+'/nsis-bundle-3.12.tar.gz';
  const dir=path.resolve(deps,'nsis-bundle/windows');
  verifiedDownload('https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%401.2.1/nsis-bundle-3.12.tar.gz',
    archive,'56997fdefe25e7928a1a68b4583d08b240b66cf660234053b20131a74cc082f4');
  run('tar.exe','-xzf',archive,'-C',deps);
  const size=Object.values(files).reduce((n,file)=>n+Math.ceil(fs.statSync(file).size/1024),0);
  const extra=signing.enabled?['/DSIGN_UNINSTALL="'+process.execPath+'" "'+path.resolve('windows/sign.cjs')+'" "%1"']:[];
  execFileSync(path.join(dir,'makensis.exe'),['/V3','/INPUTCHARSET','UTF8','/DVERSION='+version,
    '/DDIST='+path.resolve(dest),'/DSIZE_KB='+size,...extra,path.resolve('windows/installer.nsi')],
    {env:{...process.env,NSISDIR:dir},stdio:'inherit',windowsHide:true});
}
function dist() {
  signing.preflight();
  const dest=mkdir('dist/'+version+'/windows');
  const name='Markdown-Studio-'+version+'-win-x64';
  const files={'Markdown Studio.exe':bin,'Markdown Studio Native.exe':light,'LICENSE.txt':'LICENSE',
    'THIRD_PARTY_NOTICES.txt':web+'/THIRD_PARTY_NOTICES.txt', '使用说明.md':'windows/README.md'};
  for (const [out,src] of Object.entries(files)) fs.copyFileSync(src, dest+'/'+out);
  if (!signing.enabled) console.warn('未指定代码签名证书。生成的程序与安装包仅用于未签名测试。');
  for (const file of ['Markdown Studio.exe','Markdown Studio Native.exe']) signing.sign(path.join(dest,file));
  // Windows tar.exe can replace non-ANSI command-line filenames with '?'.
  // Keep archive paths in UTF-8, including on non-Chinese Windows installations.
  const payload=Object.fromEntries(Object.keys(files).map(file=>[file,fs.readFileSync(path.join(dest,file))]));
  fs.writeFileSync(path.join(dest,name+'.zip'),zipSync(payload));
  installer(dest,files);
  signing.sign(path.join(dest,name+'-setup.exe'));
  write(dest+'/SHA256SUMS.txt',['Markdown Studio.exe','Markdown Studio Native.exe',name+'.zip',name+'-setup.exe']
    .map(f=>digest(dest+'/'+f)+'  '+f+'\n').join(''));
  run(process.execPath,'windows/tests/distribution.cjs');
  run(process.execPath,'windows/tests/installer.cjs');
  console.log('Windows x64 · '+path.resolve(dest));
}
if(process.platform!=='win32') throw Error('请在 64 位 Windows 中构建。');
if (args.has('--dist')) {
  signing.preflight();
  delete process.env.STUDIO_CASE; // Release validation always covers all groups.
}
const sdk=dependency('microsoft.web.webview2','1.0.4402.50','ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b');
const json=dependency('nlohmann.json','3.12.0','88777c34865f4da2621dd9adcdf708cfddd2d529b4b9f67f5dea1a2cb4a8eb7f');
const md4c=path.resolve(build,'deps/md4c-release-0.5.3');
const source=build+'/deps/md4c-0.5.3.tar.gz';
verifiedDownload('https://codeload.github.com/mity/md4c/tar.gz/refs/tags/release-0.5.3',source,
  '353c346f376b87c954a13f3415ede2d51264cc61dc5abcd38ff1d2aa0d059b9e');
run('tar.exe','-xf',source,'-C',build+'/deps');
// MD4C 0.5.3 uses a single narrow string in its emphasis pass even in UTF-16 builds.
// Apply the same _T wrapper used for its other character sets in our private copy.
write(build+'/md4c.c',read(md4c+'/src/md4c.c')
  .replace('ISANYOF_(mark->ch, "*_~")','ISANYOF_(mark->ch, _T("*_~"))'));
resources(sdk,md4c);
if (args.has('--resources')) process.exit();
const cmake=cmakePath();
run(cmake,'-S','windows','-B',native,'-A','x64','-DWEBVIEW2_ROOT='+sdk,'-DJSON_ROOT='+json,'-DMD4C_ROOT='+md4c,'-DSTUDIO_VERSION='+version);
run(cmake,'--build',native,'--config','Release','--parallel','4');
if (args.has('--test') || args.has('--dist')) {
  run(path.join(path.dirname(cmake),'ctest.exe'),'--test-dir',native,'-C','Release','--output-on-failure');
  run(process.execPath,'windows/tests/desktop.cjs',path.resolve(bin));
}
if (args.has('--dist')) dist();
if (args.has('--run')) spawn(path.resolve(bin),[],{detached:true,stdio:'ignore'}).unref();
