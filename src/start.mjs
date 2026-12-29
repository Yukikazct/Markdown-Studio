import {templates,draftText} from './templates.mjs';
import {escapeHtml as esc} from './model.mjs';
import {icon,fillIcons} from './icons.mjs';
import {$,dialog,request,notice,report} from './ui.mjs';

const glyph=(name,size=16)=>'<i data-icon="'+name+'" data-size="'+size+'"></i>';
const action=(key,name,symbol,extra='')=>'<button type="button" data-action="'+key+'">'+glyph(symbol,17)+name+extra+'</button>';

async function compose(id,template) {
  const inputs=[
    ['title','题目',template.example,120],['course','课程','课程名称',64],['group','班级','专业或班级',48],
    ['name','姓名','姓名或组名',32],['student','学号','保留前导零',32],['date','日期','例：2026 年 9 月 1 日',32]
  ];
  const fields=await dialog('新建'+template.name,
    '<div class="template-form"><section><div class="template-inputs">'+inputs.map(([key,label,hint,n])=>
      '<label>'+label+'<input type="text" autocomplete="off" name="'+key+'" maxlength="'+n+'" placeholder="'+esc(hint)+'"></label>').join('')+
    '</div><small>信息均可留空，已填内容会写入文稿及本机草稿。按 F4 可跳到下一处待填内容。</small></section>'+
    '<aside><strong>文稿大纲</strong><ol>'+template.sections.map(([name])=>'<li>'+esc(name)+'</li>').join('')+
    '</ol><small>通用写作提纲，请按课程要求调整。</small></aside></div>',{style:'template-modal',ok:'创建文稿'});
  if (fields) await request('create',{id,name:fields.title.trim()||template.name,text:draftText(template,fields)});
}

export function startPage({doc,prefs,dispatch}) {
  let home=$('startPage');
  $('layout').hidden=!!doc.welcome;
  if (!doc.welcome) {
    home?.remove();
    return null;
  }
  if (!home) {
    home=document.createElement('main');
    home.id='startPage';home.setAttribute('aria-label','开始写作');
    document.body.insertBefore(home,$('layout'));
  }
  home.innerHTML='<div class="start-inner"><div class="start-heading"><div><h1>Markdown Studio</h1>'+
    '<p>按老师要求排版，也可直接检查已有的 Word 作业。</p></div>'+
    '<div class="start-actions">'+action('open','打开文件','FolderOpen')+action('new','空白文稿','Plus')+
    action('checkWord','检查 Word','ClipboardCheck')+
    action('importText','粘贴 AI 回答','ClipboardCopy','<kbd>Ctrl+V</kbd>')+'</div></div>'+
    '<button class="resume-draft" data-action="recover" hidden>'+glyph('History')+'<span></span>'+glyph('ChevronRight')+'</button>'+
    '<section aria-labelledby="templateHeading"><div class="start-section"><h2 id="templateHeading">作业模板</h2></div>'+
    '<div class="template-list">'+templates.map(t=>
      '<button type="button" data-template="'+t.id+'"><span class="template-icon">'+glyph(t.icon,22)+'</span>'+
      '<strong>'+esc(t.name)+'</strong><span>'+esc(t.detail)+'</span>'+glyph('ArrowUpRight',16)+'</button>').join('')+'</div></section>'+
    '<div class="start-lower"><section><div class="start-section"><h2>最近打开</h2><button class="clear-recent" hidden>清空记录</button></div>'+
    '<div class="start-recent"></div></section><section><div class="start-section"><h2>常用操作</h2></div>'+
    '<div class="start-tools">'+action('folder','打开文件夹','FolderOpen')+action('recover','恢复草稿','History')+
    action('courseExample','作业排版示例','BookOpenText')+action('manual','快速入门','CircleHelp','<kbd>F1</kbd>')+'</div></section></div>'+
    '<div class="start-foot">'+glyph('ShieldCheck',15)+'文稿保存在本机<span></span>'+
    '<button data-action="settings">'+glyph('Settings',15)+'偏好设置</button></div></div>';
  fillIcons(home);
  const find=s=>home.querySelector(s);
  const clear=find('.clear-recent'),list=find('.start-recent'),draft=find('.resume-draft');
  for (const b of home.querySelectorAll('[data-template]'))
    b.onclick=()=>compose(doc.id,templates.find(t=>t.id===b.dataset.template)).catch(report);
  async function refresh() {
    const [recent,records]=await Promise.all([request('recent'),request('drafts')]);
    if (!list.isConnected) return;
    draft.hidden=!records.length;
    draft.querySelector('span').textContent='有 '+records.length+' 份可恢复的草稿，点击查看';
    clear.hidden=!recent.length;
    list.replaceChildren();
    for (const file of recent) {
      const b=document.createElement('button'),name=document.createElement('strong'),dir=document.createElement('span');
      b.title=file;
      const parts=file.split(/[\\/]/);
      name.textContent=parts.pop();
      dir.textContent=parts.at(-1)||'本机';
      b.append(icon('FileText',16),name,dir);
      b.onclick=()=>request('openEntry',{file}).catch(e=>notice(e.message,5200));
      list.append(b);
    }
    if (!recent.length) {
      const empty=document.createElement('button');
      empty.className='start-empty';
      empty.append(icon('FolderInput',26),prefs.rememberRecent?'拖入 Markdown 打开，或拖入 Word 检查':'最近记录已关闭，点击打开文件');
      empty.onclick=()=>dispatch('open');
      list.append(empty);
    }
  }
  clear.onclick=async()=>{
    const ok=await dialog('清空最近记录？','<p>仅清空应用中的最近记录，不会删除文稿、历史版本或恢复草稿。</p>',{ok:'清空记录'});
    if (ok) request('clearRecent').then(refresh).catch(report);
  };
  refresh().catch(report);
  return ()=>refresh().catch(report);
}
