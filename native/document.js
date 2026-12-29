'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {diffArrays} = require('diff');
const iconv = require('iconv-lite');

const formats = {
  utf8: { label: 'UTF-8', bom: [0xef, 0xbb, 0xbf] },
  utf16le: { label: 'UTF-16 LE', bom: [0xff, 0xfe] },
  utf16be: { label: 'UTF-16 BE', bom: [0xfe, 0xff] },
  gb18030: { label: 'GB18030', bom: [] },
  big5: { label: 'Big5', bom: [] }
};
const eolName = { '\r\n': 'CRLF', '\r': 'CR', '\n': 'LF' };
const markdownFile = /\.(?:md|markdown|mdown|mkdn|mkd|mdx|txt|qmd)$/i;
const imageFile = /\.(?:png|jpe?g|gif|apng|webp|svg|avif|bmp|ico|tiff?)$/i;

function decode(bytes, override) {
  let encoding = override || 'utf8';
  let bom = Buffer.alloc(0);
  if (override && !Object.hasOwn(formats, override)) throw Error('不支持这种字符编码。');
  for (const [key, format] of Object.entries(formats)) {
    if (format.bom.length && bytes.subarray(0, format.bom.length).equals(Buffer.from(format.bom))) {
      encoding = key;
      bom = bytes.subarray(0, format.bom.length);
      break;
    }
  }
  const data = bytes.subarray(bom.length);
  if (!override && !bom.length && !require('node:buffer').isUtf8(data)) encoding = 'gb18030';
  const text = iconv.decode(data, encoding, {stripBOM: false});
  if (text.includes('\x00') || !iconv.encode(text, encoding).equals(data)) {
    throw Error('这个文件可能是二进制文件，或使用了不同的字符编码。请使用「文件 → 指定编码打开」选择原始编码。');
  }
  const ends = text.match(/\r\n|[\r\n]/g) || [];
  const counts = new Map();
  for (const e of ends) counts.set(e, (counts.get(e) || 0) + 1);
  const newline = [...counts].sort((a,b) => b[1] - a[1])[0]?.[0] || '\n';
  return {text:text.replace(/\r\n?/g, '\n'), encoding, bom, newline, mixed:counts.size > 1 ? ends : null};
}

// Preserve the terminator of each surviving line, even in a mixed-CRLF document.
function restoreLines(base, text) {
  if (!base.mixed) return text.replaceAll('\n', base.newline);
  const lines = text.split('\n');
  const changes = diffArrays(base.text.split('\n'), lines, {timeout: 200, maxEditLength: 4000});
  if (!changes) throw Error('大量修改后无法安全保留混合换行。可以另存为 UTF-8 副本。');
  let previous = 0, next = 0, replaced = [];
  for (const change of changes) {
    if (change.removed) {
      replaced = base.mixed.slice(previous, previous + change.count);
      previous += change.count;
      continue;
    }
    for (let i = 0; i < change.count; i++) {
      const ending = change.added ? replaced[i] : base.mixed[previous++];
      if (next < lines.length - 1) lines[next] += ending || base.newline;
      next++;
    }
    replaced = [];
  }
  return lines.join('');
}

function encode(base, text, asUtf8 = false) {
  const encoding = asUtf8 ? 'utf8' : base.encoding;
  let raw;
  try {raw=restoreLines(base,text);}
  catch(error) {
    // Retain the existing UTF-8 escape hatch for very large mixed-ending diffs.
    if (!asUtf8 || !base.mixed) throw error;
    raw=restoreLines({...base,mixed:null},text);
  }
  const data = iconv.encode(raw, encoding);
  if (iconv.decode(data, encoding, {stripBOM:false}) !== raw) {
    throw Error('有些字符无法用原编码保存。请选择「文件 → 另存为 UTF-8 副本」。');
  }
  return asUtf8 ? data : Buffer.concat([base.bom, data]);
}

function actualPath(file) {
  try { return fs.realpathSync.native(file); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return path.resolve(file);
  }
}

function atomicWrite(file, bytes, mode) {
  const dest = actualPath(file);
  const temp = path.join(path.dirname(dest), '.studio-' + randomUUID() + '.tmp');
  let handle;
  try {
    const stat = fs.statSync(dest, {throwIfNoEntry:false});
    if (stat) {
      if (!stat.isFile()) throw Error('目标不是普通文件。');
      fs.accessSync(dest, fs.constants.W_OK);
    }
    handle = fs.openSync(temp, 'wx', mode ?? stat?.mode ?? 0o666);
    fs.writeFileSync(handle, bytes);
    if (stat) fs.fchmodSync(handle, stat.mode & 0o777);
    fs.fsyncSync(handle);
    fs.closeSync(handle);
    handle = null;
    fs.renameSync(temp, dest);
  } finally {
    if (handle != null) fs.closeSync(handle);
    try { fs.unlinkSync(temp); } catch {}
  }
}

class Document {
  constructor({file = null, text = '', label = '', encoding, recovery = false} = {}) {
    this.id = randomUUID();
    this.file = file ? path.resolve(file) : null;
    this.label = label;
    this.recovery = recovery;
    this.bytes = this.file ? fs.readFileSync(this.file) : Buffer.from(text);
    this.base = decode(this.bytes, encoding);
    this.dirty = recovery;
  }
  info() {
    const {encoding, bom, mixed, newline} = this.base;
    return {
      id:this.id, path:this.file, name:this.file ? path.basename(this.file) : this.label || '未命名',
      encoding:formats[encoding].label + (bom.length && encoding === 'utf8' ? ' BOM' : ''),
      eol:mixed ? '混合' : eolName[newline], recovery:this.recovery
    };
  }
  detachedCopy() {
    const copy=new Document();
    // The base is replaced, never mutated, when either document is saved.
    copy.bytes=this.bytes;
    copy.base=this.base;
    return copy;
  }
  changedOnDisk() {
    if (!this.file) return false;
    try { return !this.bytes.equals(fs.readFileSync(this.file)); }
    catch (error) { if (error.code === 'ENOENT') return true; throw error; }
  }
  save({id, text, dest = this.file, force = false, asUtf8 = false}) {
    if (id !== this.id) throw Error('文档已切换，已停止保存。');
    if (!dest) throw Error('请先为新文档选择保存位置。');
    const sameFile = this.file && actualPath(this.file) === actualPath(dest);
    if (sameFile && !force && this.changedOnDisk()) {
      const err = Error('文件已被其他程序修改或移走。');
      err.code = 'EXTERNAL_CHANGE';
      throw err;
    }
    const data = text === this.base.text && !asUtf8 ? this.bytes : encode(this.base, text, asUtf8);
    const next = decode(data, asUtf8 ? 'utf8' : this.base.encoding);
    if (!sameFile || force || !data.equals(this.bytes)) atomicWrite(dest, data);
    this.file = path.resolve(dest);
    this.bytes = data;
    this.base = next;
    this.dirty = false;
    this.recovery = false;
    return this.info();
  }
}

function within(root, target) {
  if (!root || !target) return false;
  const rel = path.relative(actualPath(root), actualPath(target));
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

module.exports = {Document, decode, encode, atomicWrite, actualPath, within, markdownFile, imageFile};
