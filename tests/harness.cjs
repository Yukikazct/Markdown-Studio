'use strict';
const {_electron}=require('playwright-core');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const appRoot=path.resolve(__dirname,'..');
const results=path.join(__dirname,'results');
fs.mkdirSync(results,{recursive:true});
async function launch({file,profile,packaged,debug=false}={}) {
  const errors=[];
  const args=[...(packaged?[]:[appRoot]),'--user-data-dir='+profile,'--lang=zh-CN',...(file?[file]:[])];
  const app=await _electron.launch({executablePath:packaged || require('electron'),args,timeout:20000,
    env:{...process.env,ELECTRON_DISABLE_SECURITY_WARNINGS:'true'}});
  const appInfo=await app.evaluate(({app})=>({profile:app.getPath('userData'),version:app.getVersion()}));
  if (fs.realpathSync(appInfo.profile)!==fs.realpathSync(profile)) {await app.close();throw Error('Profile isolation failed '+appInfo.profile);}
  function listen(page) {
    page.on('pageerror',e=>{errors.push(String(e));console.log('PAGE ERROR',e.message,e.stack?.slice(0,500));});
    page.on('console',c=>{
      if (['error','warning'].includes(c.type())||debug) console.log(c.type(),c.text().slice(0,400));
      if (c.type()==='error') errors.push(c.text());
    });
  }
  app.on('window',listen);
  const page=await app.firstWindow();
  if (!page.listenerCount('console')) listen(page);
  page.setDefaultTimeout(5500);
  const action=(key,value,p=page)=>app.evaluate(({BrowserWindow},{key,value,id})=>{
    const win=BrowserWindow.fromId(id);
    win.webContents.send('command',key,value);
  },{key,value,id:awaitWindowId(p)});
  function awaitWindowId(p) {return p._studioWinId;}
  async function register(p) {
    p.setDefaultTimeout(6000);
    p._studioWinId=await (await app.browserWindow(p)).evaluate(win=>win.id);
    return p;
  }
  await register(page);
  const shot=async(name,p=page)=>{
    await p.waitForTimeout(240);
    await p.screenshot({path:path.join(results,name+'.png'),scale:'css'});
  };
  const snapshot=(p=page)=>p.evaluate(()=>window.studioSnapshot());
  const cleanup=async()=>{
    if (process.env.STUDIO_CAPTURE==='1' && !page.isClosed())
      await page.screenshot({path:path.join(results,'last-'+path.basename(process.argv[1],'.cjs')+'.png'),
        timeout:2500,scale:'css'}).catch(()=>{});
    await app.evaluate(({BrowserWindow})=>{for (const win of BrowserWindow.getAllWindows())win.destroy();}).catch(()=>{});
    await app.close().catch(()=>{});
  };
  return {app,page,action,register,shot,snapshot,cleanup,errors,info:appInfo};
}
function setup() {
  const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'studio-e2e-')));
  const profile=path.join(base,'profile'),files=path.join(base,'文稿');
  fs.mkdirSync(files);fs.mkdirSync(profile);
  const clear=()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:6,retryDelay:140});
  return {base,profile,files,clear};
}
module.exports={launch,setup,results,appRoot};
