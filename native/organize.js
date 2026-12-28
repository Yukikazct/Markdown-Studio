'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {within, markdownFile, actualPath}=require('./document');

function nameInside(dir,name,isFolder) {
  name=String(name||'').trim();
  if (!name || name.startsWith('.') || /[\x00-\x1f/:\\]/.test(name)) throw Error('名称不能为空、以点开头或含斜线。');
  if (!isFolder && !markdownFile.test(name)) name+='.md';
  const dest=path.join(dir,name);
  if (fs.existsSync(dest)) throw Error('这里已有同名文件或文件夹。');
  return dest;
}
function inspect(root,file) {
  if (!file || !within(root,file)) throw Error('路径已变更，请重新打开文件夹。');
  const stat=fs.lstatSync(file);
  const dir=stat.isDirectory();
  if (!dir && (!stat.isFile() || !markdownFile.test(file))) throw Error('只能管理文稿和文件夹。');
  return {dir,base:dir?file:path.dirname(file),isRoot:actualPath(root)===actualPath(file)};
}
function manage(root,{file,op,name}) {
  const {dir,base,isRoot}=inspect(root,file);
  if (op==='newFile' || op==='newFolder') {
    const dest=nameInside(base,name,op==='newFolder');
    if (op==='newFolder') fs.mkdirSync(dest);
    else fs.writeFileSync(dest,'',{flag:'wx'});
    return dest;
  }
  if (isRoot) throw Error('请在访达中管理根文件夹。');
  if (op==='rename') {
    const dest=nameInside(path.dirname(file),name,dir);
    fs.renameSync(file,dest);
    return dest;
  }
  if (op==='duplicate' && !dir) {
    const dest=nameInside(base,name,false);
    fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL);
    return dest;
  }
  throw Error('无法执行这项文件操作。');
}
module.exports={manage,inspect};
