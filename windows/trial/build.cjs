'use strict';
// Build a single-file, offline trial. The only sample allowed is the bundled
// fictional statistics exercise, exported by the real Windows test host.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {unzipSync,strFromU8}=require('fflate');
const esbuild=require('esbuild');
const {instructions,filename}=require('./exercise.cjs');
const {version}=require('../../package.json');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'dist',version,'Word交稿检查-离线体验.html');
const read=n=>fs.readFileSync(path.resolve(root,n),'utf8').replace(/\r\n/g,'\n');
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function sample(revised=false) {
  const file=path.join(root,'tests/results/windows',revised?'revised.docx':'handin.docx');
  if (!fs.existsSync(file)) throw Error('请先运行 npm run test:win 生成桌面版统计练习。');
  const bytes=fs.readFileSync(file);
  if (bytes.length>32000) throw Error('Unexpected demo file size.');
  const parts=unzipSync(bytes);
  const doc=strFromU8(parts['word/document.xml']);
  const styles=strFromU8(parts['word/styles.xml']);
  if (!doc.includes('如何估计平均等候时间') || !doc.includes('示例同学') || /Private|隐私样稿/.test(doc) ||
      doc.includes('七点五分钟')!==revised || !styles.includes(revised?'宋体':'楷体') ||
      Object.keys(parts).some(n=>!['[Content_Types].xml','_rels/.rels','word/_rels/document.xml.rels','word/document.xml','word/styles.xml','word/footer.xml'].includes(n)))
    throw Error('Unexpected sample. Regenerate it with npm run test:win.');
  return bytes.toString('base64');
}
function build() {
  const js=esbuild.buildSync({absWorkingDir:root,entryPoints:['windows/trial/index.mjs'],bundle:true,write:false,metafile:true,
    format:'iife',charset:'utf8',target:'chrome110',minify:true,legalComments:'eof',
    define:{__EXAMPLE__:JSON.stringify(sample()),__REVISED__:JSON.stringify(sample(true)),
      __EXERCISE__:JSON.stringify(instructions),__FILENAME__:JSON.stringify(filename+'.docx')}});
  const entry=Object.values(js.metafile.outputs)[0],notices=[read('LICENSE')];
  const dirs=new Set();
  for (const key of Object.keys(entry.inputs)) {
    const dir=key.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1];
    if (dir) dirs.add(dir);
  }
  for (const dir of [...dirs].sort()) {
    const {name,version}=JSON.parse(read(dir+'/package.json'));
    const license=fs.readdirSync(path.join(root,dir)).find(f=>/^licen[sc]e(?:\..+)?$/i.test(f));
    if (!license) throw Error('Missing license for '+name);
    notices.push(name+' '+version+'\n'+read(dir+'/'+license));
    for (const extra of ['NOTICE','NOTICE.txt','THIRD_PARTY_NOTICES']) if (fs.existsSync(path.join(root,dir,extra))) notices.push(read(dir+'/'+extra));
  }
  const source=js.outputFiles[0].text.replace(/\r\n/g,'\n').replace(/<\/script/gi,'<\\/script');
  const hash=crypto.createHash('sha256').update(source).digest('base64');
  const css=esbuild.transformSync(read('windows/trial/theme.css'),{loader:'css',minify:true,charset:'utf8'}).code;
  const values={HASH:hash,CSS:css,SCRIPT:source,LICENSES:escape(notices.join('\n\n----------------------------------\n\n')),VERSION:version};
  const html=read('windows/trial/index.html').replace(/__(HASH|CSS|SCRIPT|LICENSES|VERSION)__/g,(_,k)=>values[k]);
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,html);
  console.log(path.relative(root,out)+' · '+Math.round(Buffer.byteLength(html)/1024)+' KB · '+[...dirs].join(', '));
  return out;
}
if (require.main===module) build();
module.exports={build,out};
