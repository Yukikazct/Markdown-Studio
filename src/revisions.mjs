import {diffLines} from 'diff';
import {dialog,request,notice} from './ui.mjs';

// Show source as text. Reopening a version must never load its remote images,
// execute diagrams or modify the open original.
const limit=120000;
function source(host,text) {
  host.className='revision-view';
  host.textContent=text.slice(0,limit)+(text.length>limit?'\n\n… 预览已截断。打开副本可查看全文。':'') || '（空文稿）';
}
function comparison(host,before,current) {
  if (before===current) {
    source(host,before);
    return '两个版本正文相同';
  }
  const segments=before.length+current.length<1_000_000 &&
    diffLines(before,current,{timeout:90,maxEditLength:1500});
  if (!segments) {
    source(host,before);
    return '差异较大，已切换到原文预览';
  }
  host.className='revision-view changes';
  host.replaceChildren();
  let additions=0,deletions=0,shown=0;
  for (const {added,removed,count,value} of segments) {
    if (added) additions+=count;
    if (removed) deletions+=count;
    if (shown>=limit) continue;
    const row=document.createElement('div');
    row.className=added?'added':removed?'removed':'unchanged';
    if (!added && !removed && count>7) {
      const lines=value.trimEnd().split('\n');
      row.textContent=lines.slice(0,2).join('\n')+'\n⋯ '+(count-4)+' 行未修改 ⋯\n'+lines.slice(-2).join('\n');
    } else row.textContent=value.slice(0,limit-shown).replace(/\n$/,'') || ' ';
    shown+=row.textContent.length;
    host.append(row);
  }
  if (shown>=limit) host.append('… 仅显示部分差异');
  return '当前文稿新增 '+additions+' 行，删除 '+deletions+' 行';
}

export async function inspectCopies(kind,doc,current,legacy) {
  const history=kind==='versions',disk=kind==='disk',drafts=kind==='drafts';
  if (!drafts && !doc.path) return notice('请先保存文稿');
  const entries=disk?[{id:doc.id,name:doc.name,path:doc.path}]:await request(kind);
  if (drafts && legacy) entries.push({id:'legacy',name:'1.0 版最后一次缓存'});
  if (!entries.length) return notice(history?'这篇文稿暂时没有历史版本':'目前没有可恢复的草稿');
  let result=null,serial=0;
  const title=disk?'与磁盘文件比较':history?'历史版本':'恢复草稿';
  await dialog(title,
    '<div class="revision-grid"><div class="revision-list" aria-label="可用版本"></div>'+
    '<div class="revision-pane"><div class="revision-tabs"><button type="button" class="before">原文</button>'+
    '<button type="button" class="compare">与当前文稿比较</button></div>'+
    '<div class="revision-info" role="status"></div><div class="revision-view" tabindex="0"></div></div></div>'+
    '<div class="revision-actions">'+(history?'<button type="button" class="clear-history">清除历史版本…</button>':'')+
    (disk?'<button type="button" class="standard reload">从磁盘重新载入…</button>':'<span>打开副本不会替换当前文稿</span>')+
    '<button type="button" class="standard primary open-copy" disabled>'+(disk?'将当前文稿另存为…':'打开副本')+'</button></div>',{
    noActions:true,style:'revisions',cleanup:()=>{serial++;},
    init(body,modal) {
      const find=s=>body.querySelector(s);
      const list=find('.revision-list'),host=find('.revision-view'),info=find('.revision-info');
      const open=find('.open-copy'),compare=find('.compare'),before=find('.before');
      let selected,text,diff=!drafts;
      const finish=id=>{result=id;modal.close();};
      const render=()=>{
        if (typeof text!=='string') return;
        before.setAttribute('aria-pressed',String(!diff));
        compare.setAttribute('aria-pressed',String(diff));
        if (diff) info.textContent=comparison(host,text,current);
        else {
          info.textContent=text.replace(/\s/g,'').length.toLocaleString('zh-CN')+' 字符 · '+text.split('\n').length.toLocaleString('zh-CN')+' 行';
          source(host,text);
        }
        host.scrollTop=0;
      };
      const pick=async (entry,button)=>{
        const turn=++serial;
        list.querySelector('[aria-current]')?.removeAttribute('aria-current');
        button.setAttribute('aria-current','true');
        open.disabled=true; text=null; host.replaceChildren();
        info.textContent='正在读取…';
        try {
          const value=entry.id==='legacy'?legacy:await request(disk?'diskText':history?'versionText':'draftText',entry.id);
          if (turn!==serial || !modal.open) return;
          selected=entry.id;
          if (value==null) {
            info.textContent='磁盘上的文件已移走。请另存当前文稿。';
            find('.reload').disabled=true;
          } else {text=value;render();}
          open.disabled=false;
        } catch(e) {
          if (turn!==serial) return;
          info.textContent=e.message;
          open.disabled=!disk;
        }
      };
      compare.onclick=()=>{diff=true;render();};
      before.onclick=()=>{diff=false;render();};
      open.onclick=()=>finish(disk?'saveAs':selected);
      if (history) find('.clear-history').onclick=()=>finish('clear');
      if (disk) find('.reload').onclick=()=>finish('reload');
      for (const entry of entries) {
        const b=document.createElement('button'),label=document.createElement('strong'),detail=document.createElement('span');
        b.type='button';
        const date=entry.date?new Date(entry.date).toLocaleString('zh-CN',{hour12:false}):'';
        label.textContent=history?date:entry.name;
        detail.textContent=history?doc.name:disk?'磁盘上的文件':date;
        b.title=entry.path||label.textContent;
        b.append(label,detail);
        b.onclick=()=>pick(entry,b);
        list.append(b);
      }
      pick(entries[0],list.firstElementChild);
      list.firstElementChild.focus();
    }
  });
  if (!result || disk) return result;
  if (result==='clear') await request('clearVersions');
  else if (result==='legacy') await request('restoreLegacy',legacy);
  else await request(history?'readVersion':'restore',result);
}
