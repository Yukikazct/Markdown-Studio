import {icon,fillIcons} from './icons.mjs';
import {escapeHtml as esc} from './model.mjs';

export const $=id=>document.getElementById(id);
export const native=window.markdownStudio;
export async function request(key,value) {
  const result=await native.request(key,value);
  if (result.error) throw Error(result.error);
  return result.value;
}
let toastTimer;
export function notice(message,delay=2600) {
  const node=$('toast');
  clearTimeout(toastTimer);node.textContent=message;node.hidden=false;
  toastTimer=setTimeout(()=>node.hidden=true,delay);
}
export function report(error) { console.error(error); notice(error?.message || String(error),6000); }
export function closePop(){
  $('pop').hidden=true;
  document.querySelector('.is-open')?.classList.remove('is-open');
}
function positionPop(button) {
  const pop=$('pop'), rect=button.getBoundingClientRect();
  pop.hidden=false;
  pop.style.left=Math.max(8,Math.min(rect.left,innerWidth-pop.offsetWidth-10))+'px';
  pop.style.top=Math.max(5,Math.min(innerHeight-pop.offsetHeight-6,rect.top>innerHeight/2?rect.top-pop.offsetHeight-5:rect.bottom+5))+'px';
  button.classList.add('is-open');
}
export function menu(button,entries,dispatch) {
  if (button.classList.contains('is-open')) {closePop();return;}
  closePop();
  const pop=$('pop');pop.replaceChildren();
  for (const entry of entries) {
    if (!entry) {pop.append(document.createElement('hr'));continue;}
    const [name,label,command,value,key]=entry;
    const b=document.createElement('button');b.append(icon(name,15),label);
    b.dataset.command=command;
    if (key) {const kbd=document.createElement('kbd');kbd.textContent=key;b.append(kbd);}
    b.onclick=()=>{closePop();dispatch(command,value);};
    pop.append(b);
  }
  positionPop(button);
}
export function showStats(values) {
  closePop();
  $('pop').innerHTML='<div class="stat-grid">'+Object.entries(values).map(([k,v])=>'<span>'+esc(k)+'</span><span>'+esc(v)+'</span>').join('')+'</div>';
  positionPop($('count'));
}
document.addEventListener('pointerdown',e=>{
  if (!e.target.closest('#pop,.is-open')) closePop();
},true);
window.addEventListener('resize',closePop);
document.addEventListener('keydown',e=>{
  if (!$('pop').hidden) {
    if (e.key==='Escape') {closePop();e.preventDefault();return;}
    if (e.key==='ArrowDown'||e.key==='ArrowUp') {
      const entries=[...$('pop').querySelectorAll('button')];
      if (!entries.length) return;
      const i=entries.indexOf(document.activeElement);
      entries[(i+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length].focus();
      e.preventDefault();
    }
  }
},true);

let closingDialog;
export function dialog(title,content,options={}) {
  const modal=$('modal'),form=$('form'),body=$('dialogBody');
  if (modal.open) return Promise.resolve(null);
  // HTMLDialogElement.close() clears "open" immediately, but its close event
  // runs later. Reopening before cleanup would erase the new dialog's body.
  if (closingDialog) return closingDialog.then(()=>dialog(title,content,options));
  closePop();
  $('dialogTitle').textContent=title;
  $('dialogFoot').hidden=!!options.noActions;
  $('accept').textContent=options.ok || '确定';
  body.innerHTML=content;
  modal.classList.toggle('wide',!!options.wide);
  if (options.style) modal.classList.add(options.style);
  fillIcons(body);
  modal.returnValue='';
  modal.showModal();
  let release;
  closingDialog=new Promise(resolve=>{release=resolve;});
  const input=body.querySelector('input:not([type=checkbox]),select,button');
  input?.focus(); if (input?.type==='text') input.select();
  return new Promise(resolve=>{
    const submit=e=>{
      if (e.submitter?.value==='cancel') return;
      if (!form.checkValidity()) {e.preventDefault();return;}
      modal.returnValue='ok';
    };
    const enter=e=>{
      if (e.key==='Enter' && !e.isComposing && !options.noActions && e.target.tagName==='INPUT') {
        e.preventDefault();form.requestSubmit($('accept'));
      }
    };
    form.addEventListener('submit',submit);form.addEventListener('keydown',enter);
    modal.addEventListener('close',()=>{
      form.removeEventListener('submit',submit);form.removeEventListener('keydown',enter);
      const result=modal.returnValue==='ok'?Object.fromEntries(new FormData(form)):null;
      if (options.style) modal.classList.remove(options.style);
      try {options.cleanup?.();}
      finally {
        body.replaceChildren();closingDialog=null;release();resolve(result);
      }
    },{once:true});
    options.init?.(body,modal);
  });
}
export const inputRow=(title,name,value='',attributes='')=>'<label>'+esc(title)+'<input autocomplete="off" name="'+name+'" value="'+esc(value)+'" '+attributes+'></label>';
export const selectRow=(title,name,options,selected)=>'<label>'+esc(title)+'<select name="'+name+'">'+Object.entries(options).map(([key,name])=>
  '<option value="'+key+'"'+(String(selected)===key?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
export const checkRow=(title,name,checked)=>'<label>'+esc(title)+'<input name="'+name+'" type="checkbox"'+(checked?' checked':'')+'></label>';
export function shortcuts() {
  const pairs=[
    ...(native.campus?[['开始与作业模板','Ctrl+Alt+N'],['下一处模板提示','F4'],['粘贴 AI 回答','Ctrl+Alt+V'],['排版与提交','Ctrl+Alt+E'],['检查 Word 作业','Ctrl+Alt+W']]:[]),
    ['跳转到章节或行','⇧ ⌘ J'],['上一节 / 下一节','⌥ ⌘ ← / →'],['章节书签','⇧ ⌘ B'],['折叠当前章节 / 全部展开','⌥ ⌘ [ / ]'],
    ['显示或隐藏侧边栏','⇧ ⌘ L'],['源代码模式','⌘ /'],['阅读模式','⇧ ⌘ E'],['快速打开','⇧ ⌘ O'],['搜索文件夹','⇧ ⌘ F'],
    ['一级到六级标题','⌘ 1 – 6'],['正文','⌘ 0'],['粗体 / 斜体','⌘ B / ⌘ I'],['插入表格','⌥ ⌘ T'],['插入公式块','⌥ ⌘ B'],['插入代码块','⌥ ⌘ C'],['新建标签页','⌘ T'],
    ['切换任务 / 退出代码块','⌘ ↩'],['完成当前块编辑','Esc'],['软换行','⇧ ↩'],['打开链接','⌘ 单击'],['专注 / 打字机模式','F8 / F9'],
    ['查找与替换','⌥ ⌘ F'],['保存 / 另存为','⌘ S / ⇧ ⌘ S'],['偏好设置','⌘ ,']
  ];
  return dialog('快捷键','<div class="keys">'+pairs.map(([a,b])=>'<span>'+a+'</span><kbd>'+b+'</kbd>').join('')+'</div>',{noActions:true});
}
export async function quickOpen(fullText,doc) {
  if (!doc.root) {await request('folder');if (!doc.root) return;}
  let seq=0, timer, chosen;
  await dialog(fullText?'在文件夹中查找':'快速打开','<input class="look-up" placeholder="'+(fullText?'输入要查找的文字':'输入文件名')+'"><div class="matches"></div>',
    {noActions:true,wide:true,init:(body,modal)=>{
      const field=body.querySelector('input'),results=body.querySelector('.matches');
      let matches=[],index=0;
      const choose=i=>{chosen=matches[i];if(chosen)modal.close();};
      const update=async()=>{
        const id=++seq;
        if (fullText && !field.value.trim()) {results.textContent='';matches=[];return;}
        const data=await request('search',{query:field.value,fullText});
        if (id!==seq || !modal.open) return;
        results.replaceChildren();matches=data;index=0;
        if (!matches.length) results.innerHTML='<div class="empty">没有找到匹配的内容</div>';
        for (const [n,item] of matches.entries()) {
          const b=document.createElement('button');
          b.type='button';b.classList.toggle('picked',n===0);
          b.innerHTML='<strong>'+esc(item.name)+(item.line?' · 第 '+item.line+' 行':'')+'</strong><span>'+esc(item.excerpt||item.relative)+'</span>';
          b.onclick=()=>choose(n);
          results.append(b);
        }
      };
      field.oninput=()=>{clearTimeout(timer);seq++;timer=setTimeout(()=>update().catch(report),120);};
      field.onkeydown=e=>{
        if (e.isComposing) return;
        if (e.key==='Enter') {e.preventDefault();choose(index);}
        if (!matches.length || !['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();results.children[index].classList.remove('picked');
        index=(index+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;
        const b=results.children[index];b.classList.add('picked');b.scrollIntoView({block:'nearest'});
      };
      update().catch(report);
    }});
  clearTimeout(timer);seq++;
  if (chosen) await request('openEntry',chosen);
}
