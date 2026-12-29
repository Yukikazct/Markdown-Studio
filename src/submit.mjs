import {dialog,request,notice,$} from './ui.mjs';
import {prepare,deliver} from './delivery.mjs';
import {styleText} from './output.mjs';
import {publicationCss,defaultPublication,suggestedBase,pageMetrics,sizeLabel} from './publication.mjs';
import {formatControls} from './course-presets.mjs';
import {namedFile,namingFields,normalizeRules,ruleProblems,ruleError} from './course-rules.mjs';
import {requirementControls} from './requirements-panel.mjs';
import {icon} from './icons.mjs';

const memory=new WeakMap();
export const hasSubmission=doc=>memory.has(doc);
const fileTypes={docx:'Word 文档',pdf:'PDF 文档',zip:'Word 和 PDF 压缩包'};
const screen='<div class="submit-grid">'+
  '<div class="submit-controls"><div class="submit-tabs">'+
    '<button type="button" class="format-tab" aria-pressed="true">排版设置</button>'+
    '<button type="button" class="rule-tab" aria-pressed="false">老师要求</button>'+
    '<button type="button" class="review-tab" aria-pressed="false">提交检查<span></span></button></div>'+
    '<div class="format-panel"></div><div class="rules-panel" hidden></div><div class="review-panel" hidden>'+
    '<div class="word-count"></div><div class="rule-summary"></div><button type="button" class="edit-rules">设置老师要求</button>'+
    '<small>按汉字和英文单词估算，排除标题、表格、题注、代码、公式和参考文献等。统计口径可能与 Word 不同。</small>'+
    '<div class="check-heading" role="status"></div><div class="check-list"></div>'+
    '<small>点击问题回到原文。仅检查格式和引用编号，不核实资料真实性或课程合规性。</small></div></div>'+
  '<div class="preview-area"><div class="preview-toolbar"><strong>版式预览</strong><span class="layout-note"></span>'+
    '<button type="button" class="fit-page" title="切换适应宽度或实际大小">适应宽度</button></div>'+
    '<div class="page-window" tabindex="0"><div class="preview-sheet"></div></div>'+
    '<div class="preview-stats"></div></div></div>'+
  '<div class="submit-message" role="status" hidden></div>'+
  '<div class="submit-footer"><div class="submit-filename"><input aria-label="导出文件名" type="text" maxlength="90" autocomplete="off"><span></span></div>'+
  '<select class="submit-type" aria-label="导出格式"><option value="docx">Word (.docx)</option><option value="pdf">PDF (.pdf)</option>'+
  '<option value="zip">Word + PDF (.zip)</option></select><button type="button" class="standard primary submit-file">导出</button></div>';
function sizePreview(box,sheet,format,fit) {
  const {width,height}=pageMetrics(format);
  sheet.style.width=width+'mm';sheet.style.minHeight=height+'mm';
  sheet.style.padding=format.margins.map(n=>n+'mm').join(' ');
  const available=box.clientWidth-42;
  sheet.style.zoom=String(fit?Math.min(1,Math.max(.25,available*25.4/96/width)):1);
}
function validateName(name) {
  if (name.length>90) return '文件名过长，请缩短至 90 个字符以内。';
  if (!name || /[\\/:*?"<>|\x00-\x1F]|[. ]$|^\.|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name))
    return '请输入有效的文件名，避免斜线、冒号和问号等特殊符号。';
  if (/\.(docx?|pdf|zip)$/i.test(name)) return '文件扩展名会自动添加，请删掉文件名末尾的扩展名。';
}
export async function submission({doc,text,prefs,jump,initial,active}) {
  const previous=memory.get(doc);
  const suggested=suggestedBase(doc,text);
  const state=previous||{format:defaultPublication(text,prefs),rules:normalizeRules(),type:'docx',entered:{},name:suggested};
  state.fields={...namingFields(text),...state.entered};
  const automatic=namedFile(state.rules,state.fields)||suggested;
  if (state.name===state.suggested) state.name=automatic;
  state.suggested=automatic;
  if (Object.hasOwn(fileTypes,initial?.type)) state.type=initial.type;
  memory.set(doc,state);
  const prepared=initial?.prepared||await prepare(text,active);
  if (!prepared || !active()) return;
  const {root,checks}=prepared;
  let observer,rendering=false;
  $('toast').hidden=true;
  await dialog('排版与提交',screen,{style:'submission',noActions:true,cleanup:()=>observer?.disconnect(),
    init(body,modal) {
      const find=selector=>body.querySelector(selector);
      const sheet=find('.preview-sheet'),box=find('.page-window'),fitButton=find('.fit-page');
      const formatPanel=find('.format-panel'),reviewPanel=find('.review-panel'),reviewTab=find('.review-tab'),formatTab=find('.format-tab');
      const rulePanel=find('.rules-panel'),ruleTab=find('.rule-tab'),count=find('.word-count'),rows=find('.check-list');
      const message=find('.submit-message'),save=find('.submit-file'),type=find('.submit-type'),name=find('.submit-filename input');
      const shadow=sheet.attachShadow({mode:'open'}),base=document.createElement('style'),styles=document.createElement('style');
      base.textContent=styleText('article.css')+(root.querySelector('.katex')?styleText('katex.min.css'):'')+
        '\n*{box-sizing:border-box}.prose{pointer-events:none}';
      const content=root.cloneNode(true);
      content.setAttribute('inert','');
      shadow.append(base,styles,content);
      let fit=true,confirmed=false,problems=[];
      const log=(text,bad=false)=>{
        message.hidden=!text;
        message.textContent=text;
        message.classList.toggle('alert',bad);
      };
      function tab(which) {
        for (const [btn,panel] of [[reviewTab,reviewPanel],[formatTab,formatPanel],[ruleTab,rulePanel]]) {
          panel.hidden=btn!==which;
          btn.setAttribute('aria-pressed',String(btn===which));
        }
      }
      function button() {
        save.textContent=confirmed?'仍然导出':'导出'+(state.type==='pdf'?' PDF':state.type==='zip'?'作业包':' Word');
      }
      function refreshChecks() {
        confirmed=false;button();
        const r=state.rules;
        const requirements=ruleProblems(state,checks);
        problems=[...requirements,...checks.issues.filter(i=>i.code!=='mathFallback'||state.type!=='pdf')];
        if (rules.pending()) problems.unshift({severity:'warning',code:'pending',title:'粘贴的老师要求还未应用',field:'pending'});
        const summary=[r.min?'至少 '+r.min+' 字':'',r.max?'至多 '+r.max+' 字':'',r.sources?'至少 '+r.sources+' 条文献':'',
          r.sections.length?r.sections.length+' 个必备章节':'',r.order.join(r.separator),r.target?fileTypes[r.target]:''].filter(Boolean);
        find('.rule-summary').textContent=summary.length?summary.join(' · '):'还没有设置课程要求，当前只检查常见问题。';
        find('.edit-rules').textContent=summary.length?'修改老师要求':'设置老师要求';
        const n=problems.length;
        reviewTab.querySelector('span').textContent=n?String(n):'✓';
        reviewTab.classList.toggle('has-issues',n>0);
        count.innerHTML='<strong>'+checks.total.toLocaleString()+'</strong> 正文字数<span>'+
          checks.han.toLocaleString()+' 汉字　'+checks.words.toLocaleString()+' 英文单词</span>';
        find('.check-heading').textContent=n?'请核对以下 '+n+' 项'+(checks.issues.length>=300?'（仅显示部分）':''):'检查完成，未发现常见格式问题';
        rows.replaceChildren();
        for (const issue of problems) {
          const b=document.createElement('button'),label=document.createElement('span');
          b.type='button';b.dataset.issue=issue.code;b.dataset.severity=issue.severity;
          label.textContent=issue.title;
          b.append(icon('CircleAlert',15),label);
          if (issue.line) {
            const pos=document.createElement('span');pos.textContent='第 '+issue.line+' 行';
            b.append(pos);
          }
          b.onclick=()=>{
            if (issue.field==='name') {name.focus();name.select();return;}
            if (issue.field==='type') {type.focus();return;}
            if (issue.field) {
              tab(ruleTab);
              if (issue.field==='pending') find('.rule-text').focus();else rules.focus();
              return;
            }
            if (!active()) {log('原稿已经修改，请关闭窗口后重新检查。',true);return;}
            // close() restores focus immediately but fires "close" later.
            // Select the target before the next keystroke can reach the old caret.
            modal.close();
            jump(issue.from??text.length,issue.to??issue.from??text.length);
            notice('修改后按 Ctrl+Alt+E 再次检查',3000);
          };
          rows.append(b);
        }
      }
      function resize() {sizePreview(box,sheet,state.format,fit);}
      function update() {
        styles.textContent=publicationCss(state.format);
        const f=state.format;
        find('.layout-note').textContent=f.paper+'　'+f.body.font+' '+sizeLabel(f.body.size).split(' ')[0]+
          '　'+(f.body.exact?'固定 '+f.body.exact+' 磅':f.body.leading+' 倍行距');
        find('.submit-filename span').textContent='.'+state.type;
        const items=[checks.total.toLocaleString()+' 正文字数'];
        if (checks.tables) items.push(checks.tables+' 张表');
        if (prepared.images) items.push(prepared.images+' 张图');
        if (prepared.editable && state.type!=='pdf') items.push(prepared.editable+' 个可编辑公式');
        if (checks.sources) items.push(checks.sources+' 条参考文献');
        find('.preview-stats').textContent=items.join('　')+'　•　连续预览，分页以导出文件为准';
        resize();refreshChecks();
      }
      name.value=state.name;
      name.oninput=()=>{state.name=name.value;refreshChecks();};
      type.value=state.type;
      type.onchange=()=>{state.type=type.value;update();log('');};
      function sync(useType=true,useName=true) {
        const generated=namedFile(state.rules,state.fields);
        if (useName && generated) name.value=state.name=state.suggested=generated;
        if (useType && state.rules.target) type.value=state.type=state.rules.target;
        update();
      }
      function validate() {
        for (const [panel,btn] of [[formatPanel,formatTab],[rulePanel,ruleTab]]) {
          const invalid=panel.querySelector(':invalid');
          if (!invalid) continue;
          tab(btn);invalid.closest('details')?.setAttribute('open','');invalid.reportValidity();return false;
        }
        const error=ruleError(state.rules);
        if (error) {tab(ruleTab);log(error,true);find('[data-rule=max]').focus();return false;}
        return true;
      }
      const rules=requirementControls(rulePanel,state,{log,
        changed:(useType=false,useName=false)=>{forms.custom();sync(useType,useName);},
        check:useName=>useName?sync(false,true):refreshChecks(),
        applied:()=>{forms.applied();sync();}
      });
      const forms=formatControls(formatPanel,state,update,log,{doc,validate,loaded:()=>{rules.refresh();sync();}});
      fitButton.onclick=()=>{fit=!fit;fitButton.textContent=fit?'适应宽度':'100%';resize();};
      reviewTab.onclick=()=>tab(reviewTab);
      formatTab.onclick=()=>tab(formatTab);
      ruleTab.onclick=find('.edit-rules').onclick=()=>tab(ruleTab);
      observer=new ResizeObserver(resize);observer.observe(box);
      update();
      tab(initial?.prepared || problems.some(i=>i.severity==='error')?reviewTab:formatTab);
      if (!reviewPanel.hidden) reviewTab.focus();
      if (initial?.prepared) log('导出前请核对检查结果，点击条目即可定位。',true);
      const close=modal.querySelector('header button');
      const cancel=e=>{if(rendering)e.preventDefault();};
      modal.addEventListener('cancel',cancel);
      modal.addEventListener('close',()=>modal.removeEventListener('cancel',cancel),{once:true});
      save.onclick=async()=>{
        if (rendering) return;
        if (!validate()) return;
        const nameError=validateName(state.name.trim());
        if (nameError) {log(nameError,true);name.focus();return;}
        if (!active()) {log('原稿已经修改，请关闭窗口后重新检查。',true);return;}
        if (!text.trim()) {log('文稿为空，请先写入内容。',true);return;}
        if (problems.length && !confirmed) {
          confirmed=true;button();tab(reviewTab);reviewPanel.scrollTop=0;
          log('还有 '+problems.length+' 项需要核对。可点击条目返回修改，或选择“仍然导出”。',true);
          return;
        }
        rendering=true;
        close.disabled=save.disabled=name.disabled=type.disabled=true;
        find('.submit-controls').inert=true;
        log('正在生成'+fileTypes[state.type]+'…');
        try {
          const result=await deliver(doc,prepared,state.format,state.type,state.name.trim());
          if (!result) {log('已取消导出，设置已保留。');return;}
          if (!modal.open) return;
          const b=document.createElement('button');
          b.type='button';b.textContent='在文件夹中显示';
          b.onclick=()=>request('revealExport').catch(err=>log(err.message,true));
          log('已导出 '+result.file.split(/[\\/]/).pop()+(result.warnings.length?'。'+result.warnings.join('，'):''));
          message.append(b);message.title=result.file;
        } catch(e) {log(e.message,true);}
        finally {
          rendering=false;
          close.disabled=save.disabled=name.disabled=type.disabled=false;
          const controls=find('.submit-controls');if (controls) controls.inert=false;
          confirmed=false;button();
        }
      };
    }
  });
}
