'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {setup,launch,results,appRoot}=require('./harness.cjs');
const {makeBook}=require('./book.cjs');
const version=require('../package.json').version;
const baseline=process.argv.includes('--baseline');
const sections=process.argv.includes('--stress')?2400:1200;
const rounds=sections===1200?5:1;
const median=values=>{
  const a=values.slice().sort((a,b)=>a-b);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
const round=n=>Math.round(n*10)/10;

async function trial(binary,book,sequence){
  const tmp=setup(),file=path.join(tmp.files,'长文测试.md');
  fs.writeFileSync(file,book);
  const chapter=sections/2;
  const prefix=book.slice(0,book.indexOf('## 第 '+chapter+' 节  阅读与记录'));
  const line=prefix.split('\n').length+2;
  const start=performance.now();
  const ctx=await launch({...tmp,file,packaged:binary});
  const {page:p,action}=ctx;
  try{
    await p.locator('.cm-content').waitFor({timeout:30000});
    const openMs=round(performance.now()-start);
    const headings=+(await p.locator('#outline .tree-row').first().getAttribute('aria-setsize'));
    assert.equal(headings,sections*2+1);
    assert.equal(ctx.info.version,baseline?'2.1.0':version);
    await p.waitForTimeout(500);
    await p.keyboard.press('Meta+ArrowDown');await p.waitForTimeout(300);
    const typing=[];
    for(const ch of '这是中文的输入延时统计测试。'){
      const start=performance.now();await p.keyboard.insertText(ch);typing.push(round(performance.now()-start));
    }
    assert((await ctx.snapshot()).includes('这是中文的输入延时统计测试。'));
    await p.waitForTimeout(550);
    await action('jump',{anchor:'第-'+chapter+'-节-阅读与记录'});
    await p.waitForTimeout(400);
    await action('mode','split');
    await p.waitForFunction(()=>!!document.querySelector('#preview .tex mjx-container'),null,{timeout:30000});
    await p.waitForTimeout(650);
    await action('jump',{line});
    await p.waitForFunction(n=>document.querySelector('#position').textContent.includes('第 '+n+' 行'),line);
    await p.waitForTimeout(450);
    const chapterInSplit=await p.textContent('#chapterName');
    const measure=async (insert,selector,expected)=>{
      await p.evaluate(()=>{
        if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) throw Error('Chromium longtask 不可用');
        window.probe={events:[],start:performance.now(),other:document.querySelector('#preview .tex mjx-container')};
        probe.observer=new PerformanceObserver(list=>{
          for(const event of list.getEntries())if(event.startTime>=probe.start)probe.events.push(event.duration);
        });
        probe.observer.observe({entryTypes:['longtask']});
      });
      await p.keyboard.insertText(insert);
      await p.waitForFunction(({selector,expected})=>document.querySelector(selector)?.textContent.includes(expected),{selector,expected},{timeout:20000});
      const visibleMs=await p.evaluate(()=>Math.round(performance.now()-probe.start));
      await p.waitForTimeout(650);
      return p.evaluate(visibleMs=>{
        probe.observer.disconnect();
        return {visibleMs,longTasksMs:probe.events,keptFormula:!!probe.other?.isConnected};
      },visibleMs);
    };
    const ordinary=await measure('研','#preview p[data-line="'+line+'"]','研大纲可以');
    const structural=await measure('\n\n## 新增结构标题\n\n','#preview h2[id="新增结构标题"]','新增结构标题');
    const globalEdit=await measure('参见脚注[^note]。\n\n[^note]: 长文备注\n\n','#preview .footnotes','长文备注');
    assert.equal(fs.readFileSync(file,'utf8'),book);
    assert.deepEqual(ctx.errors,[]);
    return {sequence,openMs,typing,typingMedianMs:round(median(typing)),chapterInSplit,ordinary,structural,globalEdit};
  }finally{await ctx.cleanup();tmp.clear();}
}
async function run(){
  const tmp=setup(),book=makeBook(sections),measurements=[];
  try{
    const folder=baseline?tmp.base:path.join(appRoot,'dist',version,'mac-arm64');
    if(baseline)execFileSync('ditto',['-x','-k',path.join(appRoot,'releases/2.1.0/github/Markdown-Studio-2.1.0-arm64-mac.zip'),tmp.base]);
    const binary=path.join(folder,'Markdown Studio.app/Contents/MacOS/Markdown Studio');
    for(let i=1;i<=rounds;i++){
      const sample=await trial(binary,book,i);
      measurements.push(sample);console.log('第 '+i+' 轮',JSON.stringify(sample));
    }
    const report={
      version:baseline?'2.1.0':version,chars:book.length,bytes:Buffer.byteLength(book),headings:sections*2+1,
      openMedianMs:median(measurements.map(s=>s.openMs)),
      typingMedianMs:median(measurements.map(s=>s.typingMedianMs)),
      ordinaryLongTasksMs:measurements.flatMap(s=>s.ordinary.longTasksMs),
      structuralLongTasksMs:measurements.flatMap(s=>s.structural.longTasksMs),
      globalLongTasksMs:measurements.flatMap(s=>s.globalEdit.longTasksMs),measurements
    };
    const file=path.join(results,'benchmark-'+report.version+'-'+sections+'.json');
    fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
    console.log('基准记录',file,report.openMedianMs,report.typingMedianMs,report.ordinaryLongTasksMs);
    if(!baseline){
      assert(measurements.every(s=>s.ordinary.keptFormula),'未改动公式应保留');
      assert(measurements.every(s=>s.chapterInSplit.includes('第 '+sections/2+' 节')),'分栏初始章节错误');
      if(sections===1200){
        assert.equal(book.length,540654);assert(report.openMedianMs<=600);
        assert(report.typingMedianMs<=8);assert(report.ordinaryLongTasksMs.every(n=>n<=50));
      }
    }
  } finally {tmp.clear();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
