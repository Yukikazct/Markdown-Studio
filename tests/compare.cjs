const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {appRoot,results}=require('./harness.cjs');
const assert=require('node:assert/strict');
const versions=['2.0.0','2.1.0'];
const entries=[];
const sections=1200;
for(let trial=1;trial<=3;trial++) {
  for(const version of trial%2?versions:versions.slice().reverse()) {
    const STUDIO_BINARY=path.join(appRoot,'dist',version,'mac-arm64','Markdown Studio.app/Contents/MacOS/Markdown Studio');
    execFileSync(process.execPath,[path.join(__dirname,'performance.cjs'),String(sections)],
      {env:{...process.env,STUDIO_BINARY},timeout:65000,stdio:['ignore','ignore','inherit']});
    const item=JSON.parse(fs.readFileSync(path.join(results,'performance-'+version+'-'+sections+'.json')));
    assert.equal(item.version,version);
    assert.equal(item.chars,540654);
    assert.equal(item.unchanged,true);
    entries.push({trial,...item});
    console.log(version,'第',trial,'轮',item.openMs+' ms','大纲',item.rendered[1],'项','输入中位数',item.medianMs+' ms');
  }
}
const both=versions.map(version=>{
  const rows=entries.filter(r=>r.version===version);
  const median=key=>rows.map(entry=>entry[key]).sort((a,b)=>a-b)[1];
  return {version,openMs:median('openMs'),editsMedianMs:median('medianMs'),outline:rows[0].rendered[1]};
});
console.log(both);
fs.writeFileSync(path.join(results,'comparison.json'),JSON.stringify({entries,medians:both},null,2)+'\n');
