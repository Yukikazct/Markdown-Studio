const {launch,setup}=require('./harness.cjs');
(async()=>{
  const tmp=setup();
  const {page,app,action,shot,snapshot,cleanup,info}=await launch({...tmp,debug:true});
  try {
    console.log(info);
    await page.waitForTimeout(1550);
    console.log(await page.evaluate(()=>[document.body.innerText.slice(0,600),document.querySelector('.cm-content')?.childElementCount,window.MathJax?.version,typeof window.mermaid]));
    await shot('welcome');
    await page.evaluate(()=>{document.querySelector('.cm-scroller').scrollTop=560;});
    await page.waitForTimeout(900);
    await shot('welcome-bottom');
    console.log(await page.evaluate(()=>[document.querySelectorAll('mjx-container').length,document.querySelectorAll('.katex').length,document.querySelectorAll('.diagram svg').length]));
    await action('mode','preview');await page.waitForTimeout(1100);
    await shot('reading');
    console.log(await page.evaluate(()=>[document.querySelectorAll('mjx-container').length,document.querySelectorAll('.katex').length,document.querySelectorAll('.diagram svg').length]));
  } finally {await cleanup();tmp.clear();}
})().catch(e=>{console.error(e);process.exitCode=1;});
