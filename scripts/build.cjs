const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');

const windows=process.argv.includes('--windows');
const out=windows?'windows/build/web':'renderer/build';
fs.mkdirSync(out,{recursive:true});
const result=esbuild.buildSync({
  entryPoints:['src/app.mjs'],bundle:true,format:'iife',target:windows?'chrome120':'chrome142',
  outfile:out+'/app.js',metafile:true,legalComments:'eof',minify:true,charset:'utf8',
  define:{'process.env.NODE_ENV':'"production"'}
});
const copies={
  'node_modules/mermaid/dist/mermaid.min.js':'mermaid.js',
  'node_modules/mathjax/es5/tex-svg-full.js':'mathjax.js'
};
for (const [original,dest] of Object.entries(copies)) fs.copyFileSync(original,path.join(out,dest));
const css=fs.readFileSync('node_modules/katex/dist/katex.min.css','utf8')
  .replace(/src:url\((fonts\/[^)]+\.woff2)\)[^;}]*/g,(_,font)=>
    'src:url(data:font/woff2;base64,'+fs.readFileSync('node_modules/katex/dist/'+font).toString('base64')+') format("woff2")');
fs.writeFileSync(out+'/katex.min.css',css);
const notices=new Set(['node_modules/mermaid','node_modules/mathjax','node_modules/katex']);
if (!windows) for (const name of ['iconv-lite','safer-buffer','diff']) notices.add('node_modules/'+name);
for (const input of Object.keys(result.metafile.inputs)) {
  const m=input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/);
  if (m) notices.add(m[1]);
}
const labels=[];
for (const folder of [...notices].sort()) {
  if (!fs.existsSync(folder+'/package.json')) continue;
  const info=JSON.parse(fs.readFileSync(folder+'/package.json','utf8'));
  const license=fs.readdirSync(folder).find(f=>/^licen[sc]e(?:\..+)?$/i.test(f) && fs.statSync(path.join(folder,f)).isFile());
  labels.push([info.name+' '+info.version+'  ('+info.license+')',license?fs.readFileSync(path.join(folder,license),'utf8'):info.homepage].join('\n'));
  for (const file of ['NOTICE','NOTICE.txt','THIRD_PARTY_NOTICES']) {
    const notice=path.join(folder,file);
    if (fs.existsSync(notice) && fs.statSync(notice).isFile()) labels.push(fs.readFileSync(notice,'utf8'));
  }
}
fs.writeFileSync(out+'/THIRD_PARTY_NOTICES.txt',labels.join('\n\n---------------------------------------\n\n'));
console.log('Markdown Studio '+require('../package.json').version+' · 本地资源已生成');
