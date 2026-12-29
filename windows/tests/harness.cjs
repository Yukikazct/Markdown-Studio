'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const results=path.join(root,'tests/results/windows');
fs.mkdirSync(results,{recursive:true});

async function until(test,label,timeout=12000) {
  const start=Date.now();
  let lastOpenError;
  while (Date.now()-start<timeout) {
    try {
      const value=await test();
      if (value) return value;
      lastOpenError=undefined;
    } catch (e) {
      // An atomic replacement may briefly make the previous path unavailable.
      // Retry only file opens inside a bounded poll. Never mask bad content.
      if (e.syscall!=='open' || !['EBUSY','EPERM','ENOENT','EACCES'].includes(e.code)) throw e;
      lastOpenError=e;
    }
    await delay(75);
  }
  throw Error('Timed out: '+label,{cause:lastOpenError});
}
function fixture() {
  const base=process.env.GITHUB_ACTIONS==='true' && process.env.LOCALAPPDATA || os.tmpdir();
  const profile=fs.realpathSync.native(fs.mkdtempSync(path.join(base,'Markdown Studio - ')));
  const files=path.join(profile,'示例');
  fs.cpSync(path.join(root,'示例'),files,{recursive:true});
  fs.writeFileSync(path.join(profile,'test-only'),'');
  return {profile,files,file:path.join(files,'读懂正态分布.md'),output:path.join(profile,'exports'),
    clear:async()=>{
      // The WebView2 GPU process can still hold its cache for a moment after the last window closes.
      for (let n=0;;++n) {
        try {await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200});return;}
        catch (e) {if(n===5)throw e; await delay(300*(n+1));}
      }
    }};
}
async function launch(exe,tmp,files=[]) {
  const errors=[], start=performance.now();
  const args=['--user-data-dir='+tmp.profile,...files];
  const hosted=process.env.GITHUB_ACTIONS==='true';
  const env={...process.env};
  // StudioIntegration has its own fixed test-only arguments. A non-elevated
  // release build can also be tested through the documented environment flag.
  if (path.basename(exe)==='StudioIntegration.exe') delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  else env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=0 --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows';
  const child=spawn(exe,args,{stdio:'ignore',windowsHide:true,env});
  const exit=once(child,'exit');
  let browser,ctx,phase='waiting for profile';
  async function cleanup() {
    if (browser) await browser.close().catch(()=>{});
    if (child.exitCode===null && !child.killed) child.kill();
    await exit;
    await delay(300);
  }
  try {
    const portFile=path.join(tmp.profile,'WebView2','EBWebView','DevToolsActivePort');
    const before=await until(async()=>{
      if (child.exitCode!==null) throw Error('Application exited early: '+child.exitCode);
      if (fs.existsSync(path.join(tmp.profile,'alert.txt'))) throw Error('Native startup dialog');
      if (!fs.existsSync(portFile)) {
        if (fs.existsSync(path.dirname(portFile))) phase='waiting for browser port';
        else if (fs.existsSync(path.join(tmp.profile,'WebView2'))) phase='waiting for EBWebView';
        return;
      }
      // WebView2 creates the file before it finishes its exclusive write.
      // Wait for both lines so a partial port number cannot target another app.
      const address=fs.readFileSync(portFile,'utf8');
      const [number,route]=address.split(/\r?\n/);
      const active=Number(number);
      if (!Number.isInteger(active) || active<1 || active>65535 || !route?.startsWith('/devtools/browser/')) return;
      const endpoint='http://127.0.0.1:'+active;
      phase='waiting for local browser response';
      const res=await fetch(endpoint+'/json/list').catch(()=>null);
      if (res?.ok) {
        const targets=await res.json();
        phase='waiting for editor ('+targets.length+' targets)';
        if (targets.some(p=>p.url==='https://mdstudio.invalid/index.html')) return endpoint;
      }
    },'WebView2 ready',hosted?45000:25000);
    browser=await chromium.connectOverCDP(before,{timeout:10000});
    ctx=browser.contexts()[0];
    const pages=()=>ctx.pages().filter(p=>p.url()==='https://mdstudio.invalid/index.html');
    function watch(p) {
      p.setDefaultTimeout(7500);
      p.on('pageerror',e=>errors.push(String(e)));
      p.on('console',m=>{if(process.env.STUDIO_VERBOSE)console.log(m.type(),m.text().slice(0,350));});
    }
    ctx.pages().forEach(watch);
    ctx.on('page',watch);
    const page=await until(()=>pages()[0],'first page');
    await page.waitForFunction(()=>window.studioSnapshot && document.querySelector('#editor[aria-busy="false"] .cm-content'));
    const loadMs=Math.round(performance.now()-start);
    const request=(key,value,p=page)=>p.evaluate(async([key,value])=>{
      const res=await window.markdownStudio.request(key,value);
      if(res.error)throw Error(res.error);
      return res.value;
    },[key,value]);
    const action=async (key,value,p=page)=>{
      fs.writeFileSync(path.join(tmp.profile,'command.json'),JSON.stringify({key,value}));
      await request('open',null,p);
    };
    const snapshot=(p=page)=>p.evaluate(()=>window.studioSnapshot());
    const shot=async(name,p=page)=>{
      await delay(350);
      await p.screenshot({path:path.join(results,name+'.png'),scale:'css',timeout:5000});
    };
    async function windowShot(name,p=page) {
      await delay(300);
      await action('captureHeader',null,p);
      const header=fs.readFileSync(path.join(tmp.profile,'header.bmp'));
      const editor=await p.screenshot({scale:'device',timeout:10000});
      const png=await p.evaluate(async images=>{
        const [bar,content]=await Promise.all(images.map(async src=>{
          const img=new Image();img.src=src;await img.decode();return img;
        }));
        if(Math.abs(bar.width-content.width)>2)throw Error('DPI mismatch: '+bar.width+' / '+content.width);
        const canvas=document.createElement('canvas');
        canvas.width=bar.width;canvas.height=bar.height+content.height;
        const brush=canvas.getContext('2d');
        brush.drawImage(bar,0,0);
        brush.drawImage(content,0,bar.height,bar.width,content.height);
        return canvas.toDataURL('image/png').split(',')[1];
      },['data:image/bmp;base64,'+header.toString('base64'),'data:image/png;base64,'+editor.toString('base64')]);
      fs.writeFileSync(path.join(results,name+'.png'),Buffer.from(png,'base64'));
    }
    return {child,exit,ctx,page,pages,request,action,snapshot,shot,windowShot,cleanup,errors,loadMs};
  } catch(e) {
    console.error('WebView2 startup phase:',phase);
    if (hosted) {
      const cache=path.join(tmp.profile,'WebView2','EBWebView');
      console.error('Created browser profile files:',fs.existsSync(cache)?fs.readdirSync(cache).length:0);
    }
    await cleanup();throw e;
  }
}
module.exports={root,launch,fixture,results,until,delay};
