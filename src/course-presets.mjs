import {escapeHtml as esc} from './model.mjs';
import {formats,fonts,pageSizes,normalizePublication,preset,sizes,sizeLabel} from './publication.mjs';
import {readSample} from './word-sample.mjs';
import {courseData,normalizeRules,readCourse} from './course-rules.mjs';
import {request} from './ui.mjs';

const key='studio-course-formats-v1';
const options=(values,current)=>Object.entries(values).map(([v,label])=>
  '<option value="'+esc(v)+'"'+(String(current)===v?' selected':'')+'>'+esc(label)+'</option>').join('');
const input=(k,label,value,min,max,step=1)=>'<label>'+esc(label)+'<input type="number" data-key="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"></label>';
const select=(k,label,values,current)=>'<label>'+esc(label)+'<select data-key="'+k+'">'+options(values,current)+'</select></label>';
const toggle=(k,label,value)=>'<label class="tick"><input type="checkbox" data-key="'+k+'"'+(value?' checked':'')+'>'+label+'</label>';
const editStyle=(name,v)=>'<div class="choice-grid">'+
  select(name+'.font','中文字体',{...fonts,[v.font]:v.font},v.font)+
  select(name+'.size','字号',Object.fromEntries([...new Set([...Object.keys(sizes).map(Number),v.size])].sort((a,b)=>a-b).map(n=>[n,sizeLabel(n)])),v.size)+
  select(name+'.latin','西文字体',Object.fromEntries(['Times New Roman','Arial','Calibri','Cambria','Consolas',v.latin].map(f=>[f,f])),v.latin)+
  select(name+'.align','对齐',{both:'两端对齐',left:'左对齐',center:'居中',right:'右对齐'},v.align)+
  select(name+'.line','行距',{...{'1':'单倍','1.25':'1.25 倍','1.5':'1.5 倍','2':'双倍'},[v.leading]:v.leading+' 倍',fixed:'固定值'},v.exact?'fixed':v.leading)+
  (v.exact?input(name+'.exact','固定行距 (磅)',v.exact,10,60,.5):input(name+'.indent','首行缩进 (字)',v.indent,0,4,.01))+
  (v.exact?input(name+'.indent','首行缩进 (字)',v.indent,0,4,.01):'')+
  input(name+'.before','段前 (磅)',v.before,0,72,.05)+input(name+'.after','段后 (磅)',v.after,0,72,.05)+
  toggle(name+'.bold','加粗',v.bold)+'</div>';
export function savedCourses() {
  try {
    const stored=JSON.parse(localStorage.getItem(key));
    if (!Array.isArray(stored)) return [];
    return stored.filter(row=>row && typeof row.name==='string' && row.name.length<=48 && row.format)
      .slice(0,24).map(row=>({name:row.name,format:normalizePublication(row.format),rules:normalizeRules(row.rules||{min:row.goal})}));
  } catch {return [];}
}
function saveCourses(courses) {
  if (courses.length>24) throw Error('最多可保存 24 个课程方案，请先移除不再使用的方案。');
  try {localStorage.setItem(key,JSON.stringify(courses));}
  catch {throw Error('无法写入本机方案，请检查可用空间。');}
}
export function formatControls(panel,state,update,log,{doc,loaded,validate}) {
  const find=s=>panel.querySelector(s);
  let selection=state.selection||state.format.key,source=state.source||'',busy=false;
  const choose=key=>{state.selection=selection=key;};
  const custom=()=>{
    if (selection==='custom') return;
    choose('custom');
    const option=new Option('自定义排版','custom',false,true);
    option.disabled=true;find('.preset-list').append(option);
    find('.delete-course')?.remove();
  };
  const useCourse=row=>{
    state.format=normalizePublication(row.format);
    state.rules=normalizeRules(row.rules);
    source=state.source='';
    reset();loaded();
  };
  function reset() {
    const courses=savedCourses();
    const active=courses.find(i=>'course:'+i.name===selection);
    const f=state.format;
    const custom=!Object.hasOwn(formats,selection) && !active;
    panel.innerHTML='<div class="preset-row"><label>排版方案<select class="preset-list">'+options(formats,selection)+
      (courses.length?'<optgroup label="我的课程">'+options(Object.fromEntries(courses.map(c=>['course:'+c.name,c.name])),selection)+'</optgroup>':'')+
      (custom?'<option selected disabled>自定义排版</option>':'')+'</select></label>'+
      '<button type="button" class="standard import-sample">读取 Word 样稿</button>'+
      '<input type="file" class="sample-file" accept=".docx" hidden></div>'+
      '<small class="sample-info">'+esc(source||'可从老师的 .docx 样稿提取格式。不会复制正文、封面或页眉。')+'</small>'+
      '<details open data-group="body"><summary>正文</summary>'+editStyle('body',f.body)+'</details>'+
      '<details data-group="heading"><summary>题目与标题</summary><label>设置对象<select class="heading-level">'+
      options({title:'文稿题目',heading1:'一级标题',heading2:'二级标题',heading3:'三级标题'},'title')+
      '</select></label><div class="heading-style">'+editStyle('title',f.title)+'</div></details>'+
      '<details data-group="page"><summary>纸张与页边距</summary><div class="choice-grid">'+
      select('paper','纸张',Object.fromEntries(Object.keys(pageSizes).map(k=>[k,k])),f.paper)+toggle('pageNumbers','显示页码',f.pageNumbers)+
      ['上','右','下','左'].map((v,i)=>input('margins.'+i,v+' (毫米)',f.margins[i],8,44,.1)).join('')+'</div></details>'+
      '<div class="course-buttons"><button type="button" class="save-course">保存为课程方案</button>'+
      (active?'<button type="button" class="delete-course">移除此方案</button>':'')+'</div>'+
      '<div class="course-editor" hidden><input maxlength="48" autocomplete="off" aria-label="课程方案名" placeholder="课程名，如大学物理实验">'+
      '<button type="button" class="standard add-course">保存</button></div>'+
      '<div class="course-share"><button type="button" class="standard load-course">导入方案</button>'+
      '<button type="button" class="standard export-course">导出方案</button>'+
      '<input type="file" class="course-file" accept=".mdcourse" hidden></div>'+
      '<small>方案只包含排版和检查条件。导出的文件不会附带正文、课程名称、姓名、学号或通知原文。</small>';
    find('.preset-list').onchange=e=>{
      choose(e.target.value);
      const stored=courses.find(c=>'course:'+c.name===selection);
      if (stored) {useCourse(stored);log('已载入本机方案，排版和检查条件已更新。');return;}
      state.format=preset(selection,state.format.paper);
      state.source=source='';
      reset();update();log('已切换排版，原有检查条件不变。');
    };
    find('.heading-level').onchange=e=>{
      const key=e.target.value;
      find('.heading-style').innerHTML=editStyle(key,state.format[key]);
    };
    find('.import-sample').onclick=()=>find('.sample-file').click();
    find('.load-course').onclick=()=>find('.course-file').click();
    find('.course-file').onchange=async e=>{
      const file=e.target.files[0];
      if (!file || busy) return;
      busy=true;
      try {
        if (!/\.mdcourse$/i.test(file.name) || file.size>32768) throw Error('请选择不超过 32 KB 的 .mdcourse 课程方案。');
        const row=readCourse(await file.text());
        if (!e.target.isConnected) return;
        choose('custom');useCourse(row);log('已导入排版和检查条件，仅用于当前文稿。可保存到本机以便复用。');
      } catch(err) {e.target.value='';log(err.message,true);}
      finally {busy=false;}
    };
    find('.export-course').onclick=async()=>{
      if (busy || !validate()) return;
      busy=true;
      try {
        const text=JSON.stringify(courseData(state),null,2);
        const result=await request('export',{id:doc.id,type:'mdcourse',name:'课程排版方案',text});
        if (panel.isConnected) log(result?'已导出方案 '+result.file.split(/[\\/]/).pop():'已取消导出方案。');
      } catch(e) {log(e.message,true);}
      finally {busy=false;}
    };
    find('.sample-file').onchange=async e=>{
      const file=e.target.files[0];
      if (!file || busy) return;
      busy=true;
      try {
        if (!file.name.toLowerCase().endsWith('.docx') || file.size>32*1024*1024) throw Error('请选择不超过 32 MB 的 .docx 样稿。');
        const data=await file.arrayBuffer();
        if (!panel.isConnected || !e.target.isConnected) return;
        const result=readSample(new Uint8Array(data),state.format);
        state.format=result.config;
        choose('custom');
        source=state.source='已读取'+result.found.join('、')+'。'+result.warnings.map(v=>v+'。').join('')+'不含样稿正文、封面和页眉。';
        reset();update();log('样稿已应用，可在左侧核对和调整格式');
      } catch(err) {e.target.value='';log(err.message,true);}
      finally {busy=false;}
    };
    find('.save-course').onclick=()=>{
      const form=find('.course-editor');
      form.hidden=!form.hidden;
      if (!form.hidden) form.querySelector('input').focus();
    };
    const addCourse=()=>{
      if (!validate()) return;
      const name=find('.course-editor input').value.trim();
      if (!name) {log('请为课程方案命名',true);return;}
      try {
        const list=savedCourses();
        if (list.some(i=>i.name===name)) {log('同名课程方案已存在，请另取名称',true);return;}
        saveCourses([{name,...courseData(state)},...list]);
        choose('course:'+name);reset();log('课程方案已保存在本机。下次可从排版方案中选择。');
      } catch(e) {log(e.message,true);}
    };
    find('.add-course').onclick=addCourse;
    find('.course-editor input').onkeydown=e=>{
      if (e.key==='Enter' && !e.isComposing) {e.preventDefault();addCourse();}
    };
    if (active) find('.delete-course').onclick=e=>{
      if (!e.target.dataset.again) {e.target.textContent='确认移除';e.target.dataset.again='1';return;}
      try {
        saveCourses(savedCourses().filter(c=>c.name!==active.name));
        choose('custom');reset();log('方案已移除，当前排版不变。');
      } catch(err) {log(err.message,true);}
    };
  }
  panel.onchange=e=>{
    const el=e.target;
    if (!el.dataset.key) return;
    if (!el.checkValidity()) {el.reportValidity();return;}
    const [a,b]=el.dataset.key.split('.');
    const format=state.format;
    if (b==='line') {
      if (el.value==='fixed') format[a].exact=Math.round(format[a].size*1.6);
      else {format[a].exact=0;format[a].leading=Number(el.value);}
      el.closest('.choice-grid').outerHTML=editStyle(a,format[a]);
    } else {
      const obj=b?format[a]:format,k=b||a;
      obj[k]=el.type==='checkbox'?el.checked:typeof obj[k]==='number'?Number(el.value):el.value;
    }
    custom();
    update();
  };
  reset();
  return {custom,applied:()=>{
    choose('custom');source=state.source='';reset();
  }};
}
