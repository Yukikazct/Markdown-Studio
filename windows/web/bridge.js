// Loaded only by the private app origin. The host verifies origin and document IDs.
(() => {
  'use strict';
  const channel=window.chrome.webview;
  const waiting=new Map();
  let dispatch, sequence=0;
  const notify=(key,value)=>channel.postMessage({key,value});
  async function request(key,value) {
    const seq=++sequence;
    // WebView messages are JSON. Preserve binary image bytes without expanding
    // each byte into a separate property, and let WebView attest dropped files.
    if (key==='image' && value?.data) {
      const data=value.data;
      if (data.length>64*1024*1024) throw Error('请选择不超过 64 MB 的图像。');
      const chunks=[];
      for (let i=0;i<data.length;i+=32766)
        chunks.push(btoa(String.fromCharCode(...data.subarray(i,i+32766))));
      value={name:value.name,base64:chunks.join('')};
    }
    return new Promise((resolve,reject)=>{
      waiting.set(seq,resolve);
      try {
        if (key==='drop') channel.postMessageWithAdditionalObjects({seq,key},value);
        else channel.postMessage({seq,key,value});
      } catch (error) {waiting.delete(seq);reject(error);}
    });
  }
  channel.addEventListener('message',({data})=>{
    if (data.seq) {
      const response=waiting.get(data.seq);
      waiting.delete(data.seq);
      response?.(data);
    } else if (data.action) dispatch?.(data.action,data.value);
  });
  Object.defineProperty(window,'markdownStudio',{value:Object.freeze({
    campus:true,
    imagePrefix:location.origin+'/images/',
    fonts:{sans:'"Segoe UI Variable Text","Segoe UI","Microsoft YaHei",sans-serif',
      serif:'Georgia,"Source Han Serif SC","SimSun",serif'},
    request,
    onCommand(fn){ dispatch=fn; },
    dirty(id,status){ notify('dirty',{id,status}); },
    draft(id,text){ notify('draft',{id,text}); },
    dropPaths(files){ return files; }
  })});
  const sync=()=>notify('ui',{
    mode:document.body.dataset.view,side:!document.body.classList.contains('no-sidebar'),
    modal:document.getElementById('modal').open,
    field:document.activeElement?.matches('input,textarea,select')||false
  });
  const observer=new MutationObserver(sync);
  observer.observe(document.body,{attributes:true,attributeFilter:['data-view','class']});
  observer.observe(document.getElementById('modal'),{attributes:true,attributeFilter:['open']});
  document.addEventListener('focusin',sync);
  document.addEventListener('focusout',sync);
  sync();
  // The file tree keeps its own context menu. Only editor selections cross this boundary.
  document.addEventListener('contextmenu',e=>{
    if (e.defaultPrevented || !e.isTrusted) return;
    e.preventDefault();
    const editable=!!e.target.closest('input:not([type=checkbox]),textarea,[contenteditable=true]');
    const selected=!!String(getSelection()) ||
      (e.target.selectionEnd||0)>(e.target.selectionStart||0);
    notify('context',{x:e.clientX,y:e.clientY,editable,selected});
  });
  window.addEventListener('keydown',e=>{
    // Never let reload, browsing history or DevTools take over the document.
    if (e.key==='F5' || e.key==='F12' || (e.ctrlKey && e.code==='KeyR') ||
        (e.altKey && !e.ctrlKey && ['ArrowLeft','ArrowRight'].includes(e.key))) e.preventDefault();
  },true);
})();
