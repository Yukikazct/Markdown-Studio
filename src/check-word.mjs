import {dialog,request} from './ui.mjs';
import {escapeHtml as esc} from './model.mjs';
import {icon} from './icons.mjs';
import {readCourse} from './course-rules.mjs';
import {savedCourses} from './course-presets.mjs';
import {recognizeRequirements} from './requirements.mjs';
import {readSample} from './word-sample.mjs';
import {assessWord,checklist,evidenceFromNotice} from './word-review.mjs';

const about='在本机读取 .docx，不上传、不修改文件。不运行宏或访问外部资源。';
const sample='题目二号黑体居中。正文宋体小四，首行缩进 2 字符，1.5 倍行距。A4，左右各 3 cm。至少 1500 字，至少 3 篇参考文献。按学号_姓名_题目命名。';
const groups={warning:['CircleAlert','发现差异'],manual:['Info','需人工核对'],ok:['CircleCheck','已检查']};
const screen='<div class="word-check-grid"><section class="check-sources">'+
  '<h3>作业文档</h3><button type="button" class="pick-word"><i data-icon="FileSearch" data-size="23"></i>'+
  '<span><strong>选择或拖入 Word 作业</strong><small>.docx · 最大 32 MB</small></span></button>'+
  '<input type="file" class="word-file" accept=".docx" hidden><small>'+about+'</small>'+
  '<div class="check-ref-heading"><h3>对照老师要求</h3><button type="button" class="clear-reference" hidden>恢复基础检查</button></div>'+
  '<div class="ref-tabs"><button type="button" class="use-notice" aria-pressed="true">粘贴通知</button>'+
  '<button type="button" class="use-preset" aria-pressed="false">样稿或方案</button></div>'+
  '<section class="check-instructions"><textarea class="rule-text" aria-label="老师的作业要求" spellcheck="false" autocomplete="off" '+
  'placeholder="粘贴要求，例如正文宋体小四，首行缩进两字符。"></textarea>'+
  '<div class="recognize-actions"><button type="button" class="check-example">填入示例</button>'+
  '<button type="button" class="standard primary compare-word" disabled>对照要求检查</button></div></section>'+
  '<section class="check-presets" hidden><label>本机课程<select class="check-course"></select></label>'+
  '<button type="button" class="standard choose-reference">读取 Word 样稿或课程方案</button>'+
  '<input type="file" class="reference-file" accept=".docx,.mdcourse" hidden>'+
  '<small>从老师的 .docx 样稿提取常用排版，或使用 .mdcourse 课程方案。</small></section>'+
  '<div class="reference-info" hidden></div></section>'+
  '<section class="word-findings"><div class="word-status" role="status"></div>'+
  '<div class="word-results" tabindex="0"></div>'+
  '<div class="check-note">仅检查已读取的普通段落，字体和字号取每段最长文字片段。正文按汉字与英文单词估算，排除已识别标题、表格、公式及参考文献等。分页、图片效果和内容真实性请另行核对。</div></section></div>'+
  '<div class="check-bottom"><div class="word-message" role="status"></div><button type="button" class="standard copy-checklist" disabled>复制检查清单</button></div>';
async function wordBytes(file) {
  if (!/\.docx$/i.test(file.name)||file.size>32*1024*1024) throw Error('请选择不超过 32 MB 的 .docx 文件。旧版 .doc 请先另存为 .docx。');
  return new Uint8Array(await file.arrayBuffer());
}
function fromCourse(data) {
  return {rules:data.rules,expected:data.format,label:'课程方案'};
}
function describeEvidence(items,manual) {
  return items.map(it=>'<div><b>'+esc(it.label)+'</b>　'+esc(it.description)+'</div>').join('')+
    (manual.length?'<div class="manual-rules"><b>需手动核对</b><ul>'+manual.slice(0,10).map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul></div>':'');
}

export async function checkWord(initial) {
  return dialog('Word 交稿检查',screen,{style:'word-check',noActions:true,init(body){
    const find=s=>body.querySelector(s);
    const pick=find('.pick-word'),upload=find('.word-file'),source=find('.check-sources');
    const input=find('.rule-text'),compare=find('.compare-word'),local=find('.check-course'),load=find('.reference-file');
    const clear=find('.clear-reference'),details=find('.reference-info'),copy=find('.copy-checklist');
    const status=find('.word-status'),output=find('.word-results'),msg=find('.word-message');
    const noticeTab=find('.use-notice'),presetTab=find('.use-preset');
    let documentData,filename='',reference,result,sequence=0,sourceSequence=0;
    const message=(text,bad=false)=>{
      msg.textContent=text;msg.classList.toggle('bad',bad);
    };
    async function toClipboard(text,success) {
      try {await request('copy',{text});message(success);}
      catch(e) {message(e.message,true);}
    }
    function render() {
      output.replaceChildren();output.scrollTop=0;status.replaceChildren();copy.disabled=true;
      if (!documentData) {
        const empty=document.createElement('div');
        empty.className='empty-inspection';
        const heading=document.createElement('strong');
        heading.textContent='手里已经有 Word 文档？';
        empty.append(icon('ClipboardCheck',42),heading,'选择作业，先查看常见交稿问题。再粘贴通知或选一份样稿，核对字体、字数、页边距和章节。');
        output.append(empty);
        return;
      }
      result=assessWord(documentData,filename,reference);
      const {rows,stats}=result;
      const title=document.createElement('h3'),figures=document.createElement('div');
      title.textContent=reference?'按'+reference.label+'检查':'基础检查';
      figures.textContent=[stats.words.toLocaleString()+' 正文字数',stats.tables+' 张表',stats.equations+' 个 Word 公式',
        stats.sources+' 条编号文献'].join('　');
      status.append(title,figures);
      for (const [key,[symbol,label]] of Object.entries(groups)) {
        const group=rows.filter(r=>r.status===key);
        if (!group.length) continue;
        const header=document.createElement('h4');
        header.textContent=label+'　'+group.length;
        output.append(header);
        for (const r of group) {
          const entry=document.createElement('section'),content=document.createElement('div'),heading=document.createElement('strong');
          entry.className='word-result '+r.status;entry.dataset.check=r.key;
          heading.textContent=r.title;content.append(heading);
          if (r.detail) {const p=document.createElement('div');p.textContent=r.detail;content.append(p);}
          if (r.samples.length) {
            const list=document.createElement('details'),summary=document.createElement('summary');
            summary.textContent='在原文中定位';list.append(summary);
            for (const p of r.samples) {
              const b=document.createElement('button'),pos=document.createElement('span');
              b.type='button';b.title='复制定位文字，回到 Word 按 Ctrl+F 查找';
              const text=[...p.text.slice(0,180)].slice(0,42).join('');
              pos.textContent='第 '+p.index+' 段';
              b.append(pos,text,icon('Copy',14));
              b.onclick=()=>toClipboard(text,'已复制该段开头。回到 Word 按 Ctrl+F 查找。');
              list.append(b);
            }
            content.append(list);
          }
          entry.append(icon(symbol,17),content);output.append(entry);
        }
      }
      copy.disabled=false;
    }
    function setReference(ref,html='') {
      reference=ref||undefined;
      clear.hidden=!ref;details.hidden=!html;
      details.innerHTML=html;
      render();
    }
    async function readFile(file) {
      if (!file) return;
      const current=++sequence;
      message('正在读取文稿…');
      try {
        const bytes=await wordBytes(file);
        if (!source.isConnected || current!==sequence) return;
        const data=readSample(bytes,undefined,true);
        documentData=data;filename=file.name;
        pick.querySelector('strong').textContent=filename;
        pick.querySelector('small').textContent='点击换一份，或在修改后重新选择';
        message('本机只读检查，原文件未修改。');render();
      } catch(e) {
        if (current!==sequence) return;
        documentData=null;filename='';result=null;
        pick.querySelector('strong').textContent='重新选择 Word 作业';
        pick.querySelector('small').textContent='.docx · 最大 32 MB';
        message(e.message.replaceAll('样稿','文稿'),true);render();
      }
    }
    function switchReference(notice) {
      noticeTab.setAttribute('aria-pressed',String(notice));presetTab.setAttribute('aria-pressed',String(!notice));
      find('.check-instructions').hidden=!notice;find('.check-presets').hidden=notice;
      sourceSequence++;local.value='';setReference(null);message('');
    }
    pick.onclick=()=>upload.click();
    upload.onchange=()=>{const file=upload.files[0];upload.value='';readFile(file);};
    pick.ondragover=e=>{e.preventDefault();};
    pick.ondrop=e=>{e.preventDefault();readFile(e.dataTransfer.files[0]);};
    noticeTab.onclick=()=>{if (noticeTab.ariaPressed!=='true') switchReference(true);};
    presetTab.onclick=()=>{if (presetTab.ariaPressed!=='true') switchReference(false);};
    clear.onclick=()=>{sourceSequence++;local.value='';setReference(null);message('已恢复基础检查。');};
    input.oninput=()=>{compare.disabled=!input.value.trim();if (reference) {setReference(null);message('通知已更新，点击“对照要求检查”重新核对。');}};
    find('.check-example').onclick=()=>{
      if (input.value.trim()) {message('请先清空通知，再填入示例。',true);return;}
      input.value=sample;input.oninput();input.focus();
    };
    compare.onclick=()=>{
      try {
        const {items,manual}=recognizeRequirements(input.value);
        if (!items.length) {setReference(null,describeEvidence(items,manual));message('没有识别到可对照的要求，请逐项人工核对。',true);return;}
        const reference={...evidenceFromNotice(items),label:'通知要求'};
        setReference(reference,'<strong>识别到 '+items.length+' 组要求</strong>'+describeEvidence(items,manual));
        message((documentData?'只对照已识别的设置。':'请选择待检查的作业。')+(manual.length?'另有 '+manual.length+' 处需人工核对。':'请对照左侧通知确认。'));
      } catch(e) {setReference(null);message(e.message,true);}
    };
    const courses=savedCourses();
    local.add(new Option(courses.length?'选择课程方案':'暂无本机课程',''));
    local.disabled=!courses.length;
    courses.forEach((c,i)=>local.add(new Option(c.name,String(i))));
    local.onchange=()=>{
      sourceSequence++;
      if (!local.value) {setReference(null);return;}
      const course=courses[Number(local.value)];
      setReference(fromCourse(course),'<strong>'+esc(course.name)+'</strong><div>核对课程中的排版和检查条件。</div>');
      message('已应用课程方案。');
    };
    find('.choose-reference').onclick=()=>load.click();
    load.onchange=async()=>{
      const file=load.files[0];load.value='';
      if (!file) return;
      const id=++sourceSequence;
      try {
        const portable=/\.mdcourse$/i.test(file.name);
        if (portable && file.size>32768) throw Error('请选择不超过 32 KB 的课程方案。');
        const data=portable?readCourse(await file.text()):readSample(await wordBytes(file));
        if (!source.isConnected || id!==sourceSequence) return;
        local.value='';
        const html='<strong>'+esc(file.name)+'</strong><div>'+esc(portable?'核对方案中的排版和检查条件。':
          '仅对照已读取的'+data.found.join('、')+'。'+data.warnings.join('。'))+'</div>';
        setReference(portable?fromCourse(data):{expected:data.observed,label:'Word 样稿'},html);
        message('已读取'+(portable?'课程方案':'对照样稿')+'。'+(documentData?'':'请选择待检查的作业。'));
      } catch(e) {if (id===sourceSequence) {setReference(null);local.value='';message(e.message,true);}}
    };
    copy.onclick=()=>{if(result)toClipboard(checklist(result),'已复制检查清单，未包含文档名和定位片段。');};
    render();
    if (initial) readFile(initial);
  }});
}
