const fs=require('node:fs');
const path=require('node:path');
const {setup,launch,results}=require('./harness.cjs');
const {performance}=require('node:perf_hooks');
const assert=require('node:assert/strict');
const repeat=Number(process.argv[2]||1200);
const {makeBook}=require('./book.cjs');
async function run() {
  const temp=setup(),book=makeBook(repeat);
  const file=path.join(temp.files,'长文测试.md');
  fs.writeFileSync(file,book);
  const start=performance.now();
  const {app,page:p,info,action,errors,cleanup}=await launch({...temp,file,packaged:process.env.STUDIO_BINARY});
  const stats={version:info.version,chars:book.length,paragraphs:repeat,bytes:Buffer.byteLength(book)};
  const now=()=>Math.round(performance.now()-start);
  try {
    await p.locator('.cm-content').waitFor({timeout:30000});
    stats.openMs=now();
    await p.waitForTimeout(500);
    stats.rendered=await p.evaluate(()=>[document.querySelectorAll('.cm-line').length,document.querySelectorAll('#outline .tree-row').length,document.querySelector('.cm-scroller').scrollHeight]);
    await p.evaluate(()=>{window.marks=[];new PerformanceObserver(list=>{window.marks.push(...list.getEntries().map(e=>Math.round(e.duration)))}).observe({entryTypes:['longtask']});});
    const times=[];
    await p.keyboard.press('Meta+ArrowDown');
    await p.waitForTimeout(300);
    for (const ch of '这是中文的输入延时统计测试。') {
      const t=now();await p.keyboard.insertText(ch);times.push(now()-t);
    }
    stats.edits=times;
    const sorted=times.slice().sort((a,b)=>a-b);
    stats.medianMs=(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
    await p.waitForTimeout(450);
    const t=now();
    await action('jump',{anchor:'第-'+Math.floor(repeat/2)+'-节-阅读与记录'});
    await p.waitForFunction(()=>document.querySelector('.cm-scroller').scrollTop>500,null,{timeout:5000});
    await p.waitForTimeout(350);
    stats.jumpActive=await p.evaluate(()=>[document.querySelector('#outline .active')?.innerText,document.querySelector('.cm-line.active-line')?.textContent]);
    stats.jumpMs=now()-t;
    stats.longTasks=await p.evaluate(()=>window.marks);
    stats.jsHeapMB=await p.evaluate(()=>Math.round(performance.memory.usedJSHeapSize/1024/1024));
    stats.unchanged=fs.readFileSync(file,'utf8')===book;
    console.log(stats);
    fs.writeFileSync(path.join(results,'performance-'+info.version+'-'+repeat+'.json'),JSON.stringify(stats,null,2));
    assert(stats.unchanged);
    assert(stats.jumpActive[0]?.includes('第 '+Math.floor(repeat/2)+' 节'));
    assert.deepEqual(errors,[]);
  }finally{await cleanup();temp.clear();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
