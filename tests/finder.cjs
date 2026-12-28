// Integration with macOS Launch Services. No default file-handler settings are changed.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync,spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {setup,appRoot,results}=require('./harness.cjs');
const version=process.argv[2]||require('../package.json').version;
const target=process.env.STUDIO_APP||path.join(appRoot,'dist',version,'mac-arm64','Markdown Studio.app');
const tmp=setup();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async (fn,ms=16000)=>{
  for(let start=Date.now();Date.now()-start<ms;){
    if (await fn())return;
    await delay(80);
  }
  throw Error('等待超时 '+fn.toString().slice(0,250));
};
async function run(n) {
  const file=path.join(tmp.files,'访达 第 '+n+' 轮.md');
  const content='# 访达第 '+n+' 轮\n\n## 本地公式\n\n$$\nx^2 + 2x + 1 = (x+1)^2\n$$\n';
  fs.writeFileSync(file,content);
  const profile=path.join(tmp.base,'profile-'+n);
  fs.mkdirSync(profile);
  const useDefault=process.env.STUDIO_DEFAULT==='1';
  if (useDefault) {
    const actual=execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',
      'ObjC.import("AppKit");function run(args){return ObjC.unwrap($.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.fileURLWithPath(args[0])).path)}',file],{encoding:'utf8'}).trim();
    assert.equal(actual,target,'当前默认应用与待测试的程序不一致');
  }
  const open=spawn('/usr/bin/open',['-n','-W',...(useDefault?[]:['-a',target]),file,'--args',
    '--user-data-dir='+profile,'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1'],{stdio:'inherit'});
  let browser,page;
  try {
    const active=path.join(profile,'DevToolsActivePort');
    await until(()=>fs.existsSync(active)||open.exitCode!==null);
    assert(fs.existsSync(active),'未打开测试应用');
    await until(()=>parseInt(fs.readFileSync(active,'utf8'),10)>0);
    const port=Number(fs.readFileSync(active,'utf8').split('\n')[0]);
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:8000});
    const context=browser.contexts()[0];
    page=context.pages()[0]||await context.waitForEvent('page',{timeout:6000});
    await page.waitForURL('**/renderer/index.html',{timeout:8000,waitUntil:'domcontentloaded'});
    await page.waitForFunction(s=>typeof window.studioSnapshot==='function' && window.studioSnapshot()===s,content,{timeout:8000});
    await page.waitForSelector('.FormulaBlock mjx-container svg',{timeout:5000});
    assert.equal(await page.locator('#fileName').textContent(),path.basename(file));
    assert.equal(await page.locator('#outline .tree-row').count(),2);
    assert.equal((await page.evaluate(()=>window.markdownStudio.request('initial'))).value.version,version);
    await page.screenshot({path:path.join(results,(useDefault?'Default-':'Finder-')+version+'-'+n+'.png'),scale:'css'});
    await page.evaluate(()=>window.markdownStudio.request('close')).catch(()=>{});
    await until(()=>open.exitCode!==null);
    assert.equal(open.exitCode,0);
    assert.equal(fs.readFileSync(file,'utf8'),content);
    console.log('✓ Launch Services 打开 '+path.basename(file)+'，标题、内容、大纲、公式和正常退出通过');
  } catch (error) {
    console.error('第 '+n+' 轮未通过',error);
    throw error;
  } finally {
    if (page&&!page.isClosed()) await page.evaluate(()=>window.markdownStudio.request('close')).catch(()=>{});
    if (browser?.isConnected()) await browser.close().catch(()=>{});
    if (open.exitCode===null) await until(()=>open.exitCode!==null,3500).catch(()=>open.kill('SIGTERM'));
  }
}
(async()=>{await run(1);await run(2);})().catch(e=>{console.error(e);process.exitCode=1;}).finally(tmp.clear);
