'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {actualPath,within,imageFile}=require('./document');
const {pipeline}=require('node:stream/promises');
const {allowed,resolveLink,imageFilename}=require('./library');

class ImageProblem extends Error {
  constructor(name,reason) {
    super('“'+name+'”'+reason+'。');
    this.name='ImageProblem';
  }
}
const encoded=name=>name.replace(/[^\p{L}\p{N}._~-]/gu,c=>
  encodeURIComponent(c).replace(/[!'()*]/g,m=>'%'+m.charCodeAt(0).toString(16).toUpperCase()));
function imagePath({raw,html}) {
  const value=html?raw.trim():raw.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g,'$1');
  return value.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,(match,name)=>{
    if(name.startsWith('#')){
      const number=name[1].toLowerCase()==='x'?parseInt(name.slice(2),16):Number(name.slice(1));
      return number<=0x10ffff?String.fromCodePoint(number):match;
    }
    return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[name.toLowerCase()];
  });
}
function sourcesFor(ctx,text,refs) {
  const files=new Map();
  for (const ref of refs) {
    const {from,to,raw}=ref;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<0 || to<=from ||
        to>text.length || text.slice(from,to)!==raw) throw Error('图片引用位置有变，请重新保存。');
    const url=imagePath(ref);
    if (!url || /^(?:[a-z][\w+.-]*:|[\\/#?])/i.test(url)) continue;
    const name=imageFilename(url);
    let decoded=name;
    try {decoded=decodeURIComponent(name);} catch {}
    if (path.isAbsolute(decoded)) throw new ImageProblem(raw,'不是相对图片路径');
    const source=resolveLink(ctx,name);
    try {
      const real=actualPath(source);
      if (!allowed(ctx,real)) throw new ImageProblem(raw,'超出当前允许读取的目录');
      const stat=fs.statSync(real,{bigint:true});
      if (!imageFile.test(source) || !imageFile.test(real) || !stat.isFile())
        throw new ImageProblem(raw,'不是支持的图片文件');
      fs.accessSync(real,fs.constants.R_OK);
      const key=stat.dev+'-'+stat.ino;
      if (!files.has(key)) files.set(key,{file:real,stat,uses:[]});
      files.get(key).uses.push({...ref,suffix:url.slice(name.length)});
    } catch(error) {
      if (error instanceof ImageProblem) throw error;
      throw new ImageProblem(raw,'不存在或无法读取');
    }
  }
  return files;
}
function replacements(text,refs,url) {
  return refs.flatMap(({from,to,uses,title,suffix,html})=>{
    const src=url+(html?suffix.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll("'","&#39;"):suffix);
    if (!uses) return [{from,to,insert:src}];
    // A definition shared with ordinary links must retain its old URL.
    if (!Array.isArray(uses) || (title && !text.slice(to).trimStart().startsWith(title)))
      throw Error('图片引用定义已失效。');
    return uses.map(({from,to})=>{
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<1 || to<from || to>text.length ||
          text[from-1]!==']' || (to>from && (text[from]!=='[' || text[to-1]!==']')))
        throw Error('图片引用格式已改变。');
      return {from,to,insert:'('+src+(title?' '+title:'')+')'};
    });
  });
}
function patch(text,changes){
  let offset=0;
  const parts=[];
  for(const {from,to,insert} of changes.sort((a,b)=>a.from-b.from)){
    if(from<offset)throw Error('图片引用范围重叠，已停止保存。');
    parts.push(text.slice(offset,from),insert);offset=to;
  }
  parts.push(text.slice(offset));
  return parts.join('');
}
const sameFile=(a,b)=>a && b && a.ino===b.ino && a.dev===b.dev;
const unchangedImage=(a,b)=>sameFile(a,b) && a.size===b.size && a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs;
const lstat=file=>fs.lstatSync(file,{throwIfNoEntry:false,bigint:true});
// Prepare all bytes before publishing any image. An exclusive link (or an
// exclusive copy on volumes without hard links) never overwrites a namesake.
async function prepareAssets(ctx,dest,text,refs=[]) {
  const unchanged={text,changes:[],rollback(){}};
  if (!ctx.doc.file || !refs.length) return unchanged;
  const base=actualPath(path.dirname(dest));
  if (base===actualPath(path.dirname(ctx.doc.file))) return unchanged;
  const files=sourcesFor(ctx,text,refs);
  if (!files.size) return unchanged;
  const folder=path.parse(dest).name+'.assets',dir=path.join(base,folder);
  const created=[],changes=[];
  let madeDir=false,dirStat,stage;
  function rollback(){
    // Only remove files that we actually created, even if a directory was swapped.
    if (!dirStat || !sameFile(dirStat,lstat(dir))) return;
    for (const [name,stat] of created) {
      if (sameFile(stat,lstat(name))) fs.unlinkSync(name);
    }
    if (madeDir) {
      try {fs.rmdirSync(dir);} catch (error) {if(error.code!=='ENOTEMPTY')throw error;}
    }
  }
  try {
    if (lstat(dest)?.isSymbolicLink()) throw Error('请直接选择目标文稿，不能通过符号链接另存图片。');
    if (lstat(dir) && !lstat(dir).isDirectory()) throw Error('图片目录已被文件或符号链接占用。');
    stage=fs.mkdtempSync(path.join(base,'.studio-images-'));
    const staged=[];
    for (const {file,uses,stat} of files.values()) {
      const tmp=path.join(stage,String(staged.length));
      try {
        const handle=await fs.promises.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
        try {
          const now=await handle.stat({bigint:true});
          if(!unchangedImage(stat,now) || !now.isFile() || !allowed(ctx,file))
            throw new ImageProblem(uses[0].raw,'在复制前发生变化');
          await pipeline(handle.createReadStream({autoClose:false}),fs.createWriteStream(tmp,{flags:'wx'}));
          const final=await handle.stat({bigint:true});
          if (!unchangedImage(now,final))
            throw new ImageProblem(uses[0].raw,'在复制过程中发生变化');
        } finally {await handle.close();}
      } catch(error) {
        if (['ENOENT','EPERM','EACCES','ELOOP','EISDIR','EIO'].includes(error.code))
          throw new ImageProblem(uses[0].raw,'不存在或无法读取');
        throw error;
      }
      staged.push({file,uses,tmp});
    }
    if (!lstat(dir)) {fs.mkdirSync(dir);madeDir=true;}
    dirStat=lstat(dir);
    if (!dirStat.isDirectory() || !within(base,dir)) throw Error('图片目录不在目标文件夹内。');
    for(const {file,tmp,uses} of staged) {
      const {name,ext}=path.parse(file);
      let candidate;
      for(let i=0;;i++) {
        candidate=path.join(dir,name+(i?'-'+i:'')+ext);
        try {
          try {fs.linkSync(tmp,candidate);}
          catch(error) {
            if (!['EPERM','ENOTSUP','EXDEV','ENOSYS'].includes(error.code)) throw error;
            fs.copyFileSync(tmp,candidate,fs.constants.COPYFILE_EXCL);
          }
          created.push([candidate,lstat(candidate)]);
          break;
        } catch(error) {if(error.code!=='EEXIST')throw error;}
      }
      const url=encoded(folder)+'/'+encoded(path.basename(candidate));
      changes.push(...replacements(text,uses,url));
    }
    fs.rmSync(stage,{recursive:true});stage=null;
    return {text:patch(text,changes),changes,rollback};
  } catch(error) {rollback();throw error;}
  finally {if(stage)fs.rmSync(stage,{force:true,recursive:true});}
}
module.exports={prepareAssets,ImageProblem};
