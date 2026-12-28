'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {gzipSync,gunzipSync} = require('node:zlib');
const {createHash,randomUUID} = require('node:crypto');
const {atomicWrite,actualPath} = require('./document');

class Versions {
  constructor(folder) { this.folder=folder; }
  prefix(file) {
    return createHash('sha256').update(actualPath(file)).digest('hex')+'-';
  }
  list(file) {
    if (!file || !fs.existsSync(this.folder)) return [];
    const prefix=this.prefix(file);
    return fs.readdirSync(this.folder).filter(id=>id.startsWith(prefix) && id.endsWith('.json.gz'))
      .sort().reverse().map(id=>({id,date:Number(id.split('-')[1])}));
  }
  remember(doc) {
    if (!doc.file || doc.bytes.length>12*1024*1024) return;
    fs.mkdirSync(this.folder,{recursive:true,mode:0o700});
    const data=gzipSync(JSON.stringify({text:doc.base.text}),{level:2});
    const id=this.prefix(doc.file)+Date.now()+'-'+randomUUID()+'.json.gz';
    atomicWrite(path.join(this.folder,id),data,0o600);
    for (const old of this.list(doc.file).slice(10)) fs.unlinkSync(path.join(this.folder,old.id));
  }
  read(file,id) {
    const version=this.list(file).find(item=>item.id===id);
    if (!version) throw Error('找不到该历史版本。');
    const zipped=fs.readFileSync(path.join(this.folder,version.id));
    return JSON.parse(gunzipSync(zipped,{maxOutputLength:80*1024*1024}).toString('utf8')).text;
  }
  clear(file) {
    for (const version of this.list(file)) fs.unlinkSync(path.join(this.folder,version.id));
  }
}
module.exports={Versions};
