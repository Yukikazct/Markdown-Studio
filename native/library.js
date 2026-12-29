'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {fileURLToPath} = require('node:url');
const {randomUUID} = require('node:crypto');
const {decode, within, imageFile, markdownFile, atomicWrite} = require('./document');
const collator = new Intl.Collator('zh-Hans', {numeric:true});
const ignored = new Set(['node_modules','.git','__pycache__','vendor','target']);
function allowed(ctx, file) {
  return Boolean((ctx.root && within(ctx.root, file)) || (ctx.doc.file && within(path.dirname(ctx.doc.file),file)));
}
function resolveLink(ctx, link) {
  if (/^file:\/\//i.test(link)) return fileURLToPath(link);
  if (/^[a-z][\w.-]*:/i.test(link)) throw Error('不支持这种链接。');
  let name = link;
  try { name = decodeURIComponent(link); } catch {}
  return path.resolve(ctx.doc.file ? path.dirname(ctx.doc.file) : ctx.root || '/', name);
}
async function listFiles(ctx, subdir) {
  const dir = subdir || ctx.root;
  if (!dir || !within(ctx.root, dir)) return [];
  const items = await fsp.readdir(dir, {withFileTypes:true});
  return items.filter(x=>!x.name.startsWith('.') && !ignored.has(x.name) &&
    (x.isDirectory() || (x.isFile() && markdownFile.test(x.name))))
    .map(x=>({dir:x.isDirectory(), name:x.name, file:path.join(dir,x.name)}))
    .sort((a,b)=>Number(b.dir)-Number(a.dir) || collator.compare(a.name,b.name));
}
async function searchLibrary(ctx, {query, fullText}) {
  const root = ctx.root;
  const version = ctx.searchId = randomUUID();
  if (!root) return [];
  const term = String(query || '').toLocaleLowerCase().trim();
  const result = [];
  const queue = [root];
  while (queue.length && result.length < 250 && ctx.searchId === version && root === ctx.root) {
    const dir = queue.shift();
    let entries;
    try { entries = await listFiles(ctx,dir); } catch { continue; }
    for (const entry of entries) {
      if (ctx.searchId !== version || root !== ctx.root) return [];
      if (entry.dir) { queue.push(entry.file); continue; }
      const relative = path.relative(root,entry.file);
      if (!fullText || !term) {
        if (relative.toLocaleLowerCase().includes(term)) result.push({...entry, relative});
      } else {
        try {
          if ((await fsp.stat(entry.file)).size > 16 * 1024 * 1024) continue;
          const data = decode(await fsp.readFile(entry.file)).text;
          let line = 0;
          for (const raw of data.split('\n')) {
            line++;
            const pos = raw.toLocaleLowerCase().indexOf(term);
            if (pos >= 0) result.push({...entry,relative,line,excerpt:raw.slice(Math.max(0,pos-36),pos+68).trim()});
            if (result.length >= 250) break;
          }
        } catch {}
      }
      if (result.length >= 250) break;
    }
  }
  return result;
}
function imageFilename(url) {
  const [pathPart]=url.split(/[?#]/);
  let decoded=pathPart;
  try {decoded=decodeURIComponent(pathPart);} catch {}
  // Preserve literal # or ? in a filename like 图#1.png. URL suffixes
  // following a complete image filename do not belong to the disk path.
  return imageFile.test(decoded)?pathPart:url;
}
async function imageResponse(contexts, request) {
  try {
    const url = new URL(request.url);
    const ctx = [...contexts.values()].find(c=>c.doc.id === url.hostname);
    if (!ctx) throw Error();
    const link = url.searchParams.get('path');
    const target=resolveLink(ctx,/^file:/i.test(link)?link:imageFilename(link));
    if (!imageFile.test(target) || (!allowed(ctx,target) && !ctx.images.has(target))) throw Error();
    const ext = path.extname(target).slice(1).toLowerCase();
    const type = ({jpg:'jpeg',svg:'svg+xml',ico:'x-icon',tif:'tiff'})[ext] || ext;
    const data = await fsp.readFile(target);
    return new Response(data,{headers:{
      'Content-Type':'image/'+type,'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'",
      'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'
    }});
  } catch {
    return new Response('', {status:404});
  }
}
function insertImage(ctx, {file, data, name}) {
  const saved = ctx.doc.file;
  if (file && !imageFile.test(file)) throw Error('请选择图像文件。');
  if (file && saved && within(path.dirname(saved),file)) return path.relative(path.dirname(saved),file);
  const ext = path.extname(file || name || '.png').toLowerCase() || '.png';
  if (!imageFile.test('asset'+ext)) throw Error('不支持此图像类型。');
  const buffer = file ? fs.readFileSync(file) : Buffer.from(data);
  if (buffer.length > 64*1024*1024) throw Error('请插入小于 64 MB 的图像。');
  if (!saved) {
    const mime = ({'.jpg':'jpeg','.svg':'svg+xml','.tif':'tiff'})[ext] || ext.slice(1);
    return 'data:image/'+mime+';base64,'+buffer.toString('base64');
  }
  const base = path.dirname(saved);
  const folder = path.join(base, path.parse(saved).name+'.assets');
  fs.mkdirSync(folder, {recursive:true});
  if (!within(base,folder)) throw Error('图像目录指向文档外部。');
  const dest = path.join(folder,(file ? path.parse(file).name : 'image')+'-'+randomUUID().slice(0,8)+ext);
  atomicWrite(dest,buffer);
  return path.relative(base,dest);
}
module.exports = {allowed, resolveLink, imageFilename, listFiles, searchLibrary, imageResponse, insertImage};
