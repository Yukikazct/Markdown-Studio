'use strict';

const {app,dialog,BrowserWindow} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {atomicWrite,actualPath} = require('./document');
const types = {pdf:'PDF',html:'HTML',png:'PNG',docx:'Word',tex:'LaTeX',epub:'EPUB',odt:'OpenDocument',txt:'纯文本',print:'打印'};

async function printPage(html,type,paper) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-output-'));
  const input=path.join(folder,'document.html');
  const win=new BrowserWindow({show:false,width:1000,height:1300,enableLargerThanScreen:true,
    webPreferences:{sandbox:true,javascript:false,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  try {
    fs.writeFileSync(input,html,{mode:0o600});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    await win.loadFile(input);
    if (type==='pdf') return await win.webContents.printToPDF({
      pageSize:['A4','Letter','A5'].includes(paper)?paper:'A4',printBackground:true,generateDocumentOutline:true,
      margins:{top:0.65,bottom:0.7,left:0.6,right:0.6}
    });
    if (type==='png') {
      const wc=win.webContents;
      wc.debugger.attach('1.3');
      try {
        const {cssContentSize}=await wc.debugger.sendCommand('Page.getLayoutMetrics');
        if (cssContentSize.height>16000) throw Error('文稿太长，无法放入单张图片。请改为导出 PDF。');
        const {data}=await wc.debugger.sendCommand('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
          clip:{x:0,y:0,width:cssContentSize.width,height:cssContentSize.height,scale:1}});
        return Buffer.from(data,'base64');
      } finally { wc.debugger.detach(); }
    }
    return await new Promise((resolve,reject)=>win.webContents.print({silent:false,printBackground:true},
      (ok,reason)=>ok || /cancel/i.test(reason) ? resolve(null) : reject(Error(reason))));
  } finally {
    if (!win.isDestroyed()) win.destroy();
    fs.rmSync(folder,{recursive:true,force:true});
  }
}
function convert(type,markdown) {
  const pandoc = ['/opt/homebrew/bin/pandoc','/usr/local/bin/pandoc','/usr/bin/pandoc',
    ...String(process.env.PATH || '').split(':').filter(Boolean).map(dir=>path.join(dir,'pandoc'))].find(p=>fs.existsSync(p));
  if (!pandoc) throw Error('导出 '+types[type]+' 需要安装 Pandoc。HTML 和 PDF 可以直接导出。');
  const to = type==='tex'?'latex':type;
  return new Promise((resolve,reject)=>{
    const child=spawn(pandoc,['--sandbox','-f','markdown+tex_math_dollars+tex_math_single_backslash+pipe_tables+task_lists+strikeout-raw_tex',
      '-t',to,'--standalone','--wrap=none','-o','-'],{stdio:['pipe','pipe','pipe'],timeout:90000});
    const chunks=[];
    let err='';
    child.stdout.on('data',chunk=>chunks.push(chunk));
    child.stderr.on('data',chunk=>{err+=chunk;});
    child.on('error',reject);
    child.on('close',code=>code===0 ? resolve(Buffer.concat(chunks)) : reject(Error(err.slice(0,400)||'导出失败')));
    child.stdin.on('error',()=>{});
    child.stdin.end(markdown);
  });
}
async function exportDocument(c,{type,html,markdown,text,paper}) {
  if (!Object.hasOwn(types,type)) throw Error('不支持的导出格式。');
  if (type==='print') { await printPage(html,type); return {printed:true}; }
  const name = path.parse(c.doc.info().name).name;
  const dest = await dialog.showSaveDialog(c.win,{title:'导出 '+types[type],
    defaultPath:path.join(c.doc.file?path.dirname(c.doc.file):app.getPath('documents'),name+'.'+type),
    filters:[{name:types[type],extensions:[type]}]});
  if (dest.canceled || !dest.filePath) return null;
  const file=dest.filePath;
  if (c.doc.file && actualPath(file)===actualPath(c.doc.file)) throw Error('请选择与源文件不同的位置。');
  const data=type==='html'?html:type==='txt'?text:
    type==='pdf'||type==='png'?await printPage(html,type,paper):await convert(type,markdown);
  atomicWrite(file,data);
  return {file};
}
module.exports={exportDocument};
