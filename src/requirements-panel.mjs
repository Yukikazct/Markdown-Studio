import {escapeHtml as esc} from './model.mjs';
import {recognizeRequirements,applyRequirements} from './requirements.mjs';
import {sectionNames,submissionTypes,namedFile,normalizeRules,ruleError} from './course-rules.mjs';

const example='正文宋体小四，1.5 倍行距，首行缩进两字符。题目二号黑体居中，一级标题三号黑体。A4 纸，上下各 2.54 cm，左右各 3 cm。正文 3000 至 5000 字，至少 5 篇参考文献，须有摘要、关键词、结论。按学号_姓名_题目命名，提交 PDF。';
const numeric=(key,title,max)=>'<label>'+title+'<input type="number" data-rule="'+key+'" min="0" max="'+max+'" step="1" placeholder="不限"></label>';
const patterns=['学号_姓名_题目','班级_学号_姓名','姓名-学号-题目','学号+姓名','学号_姓名','姓名_学号','课程_学号_姓名_题目'];

export function requirementControls(panel,state,{log,changed,check,applied}) {
  const find=s=>panel.querySelector(s);
  panel.innerHTML='<div class="rule-title"><strong>从课程通知提取要求</strong><button type="button" class="rule-example">填入示例</button></div>'+
    '<textarea aria-label="老师的要求" spellcheck="false" autocomplete="off" class="rule-text" placeholder="在这里粘贴老师的要求，例如正文小四宋体，不少于 3000 字，按学号_姓名命名。"></textarea>'+
    '<div class="recognize-actions"><button type="button" class="discard-rules" hidden>清空输入</button>'+
    '<button type="button" class="standard recognize" disabled>识别要求</button></div>'+
    '<div class="rule-preview" hidden></div><details class="original-rules" hidden><summary>查看已识别的原通知</summary><div></div></details>'+
    '<small>只在本机识别常见表述。请对照原通知核对，未列出的要求需自行处理。</small>'+
    '<div class="rule-title"><strong>当前检查条件</strong><button type="button" class="clear-rules">清除条件</button></div>'+
    '<div class="choice-grid">'+numeric('min','正文至少（字）',1000000)+numeric('max','正文至多（字）',1000000)+
    numeric('sources','编号文献至少（条）',1000)+'<label>提交格式<select class="required-type"><option value="">不限</option>'+
    Object.entries(submissionTypes).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label></div>'+
    '<details class="required-sections"><summary>必备章节<span></span></summary><div class="choice-grid">'+
    sectionNames.map(name=>'<label class="tick"><input type="checkbox" data-section="'+name+'">'+name+'</label>').join('')+'</div>'+
    '<small>只检查是否有对应的标题或标签，不判断内容是否充分。</small></details>'+
    '<label>文件命名<select class="name-rule"></select></label><div class="naming-fields"></div>';
  const input=find('.rule-text'),preview=find('.rule-preview'),run=find('.recognize'),discard=find('.discard-rules');
  const fields=find('.naming-fields'),order=find('.name-rule'),type=find('.required-type'),original=find('.original-rules');
  const choices=[...panel.querySelectorAll('[data-section]')];
  const updateSections=()=>{find('.required-sections summary span').textContent=state.rules.sections.length?'已选 '+state.rules.sections.length+' 项':'不限';};
  const fillFields=()=>{
    const r=state.rules;
    fields.innerHTML=r.order.length?'<div class="choice-grid">'+r.order.map(k=>'<label>'+k+'<input type="text" data-field="'+k+
      '" maxlength="100" autocomplete="off" placeholder="待填写"></label>').join('')+'</div>'+
      '<button class="use-name" type="button">按规则生成文件名</button><small>仅用于当前文件名，不会保存在课程方案中。</small>':'';
    for (const el of fields.querySelectorAll('[data-field]')) {
      const key=el.dataset.field;
      el.value=state.fields[key]||'';
      el.oninput=()=>{
        state.fields[key]=state.entered[key]=el.value;
        check(true);
      };
    }
    if (r.order.length) find('.use-name').onclick=()=>{
      if (!namedFile(r,state.fields)) {log('请补全文件命名需要的信息。',true);fields.querySelector('input')?.focus();return;}
      check(true);log('已按规则填写文件名，请核对下方内容。');
    };
  };
  const refresh=()=>{
    const r=state.rules;
    for (const el of panel.querySelectorAll('[data-rule]')) el.value=r[el.dataset.rule]||'';
    type.value=r.target;
    for (const el of choices) el.checked=r.sections.includes(el.dataset.section);
    updateSections();
    const pattern=r.order.join(r.separator);
    order.replaceChildren(new Option('不限',''),...[...new Set([pattern,...patterns])].filter(Boolean).map(s=>new Option(s,s)));
    order.value=pattern;
    fillFields();
  };
  const clearInput=()=>{
    preview.hidden=true;preview.replaceChildren();
    run.disabled=!input.value.trim();discard.hidden=run.disabled;
    check(false);
  };
  input.oninput=clearInput;
  discard.onclick=()=>{input.value='';clearInput();log('');};
  find('.rule-example').onclick=()=>{
    if (input.value.trim()) {log('请先清空输入，再填入示例。',true);return;}
    input.value=example;clearInput();input.focus();
  };
  run.onclick=()=>{
    let result;
    try {result=recognizeRequirements(input.value);} catch(e) {log(e.message,true);return;}
    const {items,manual}=result;
    input.scrollTop=0;
    log('');
    preview.hidden=false;
    preview.innerHTML='<strong>'+(items.length?'拟应用 '+items.length+' 组要求':'未识别到可自动应用的要求')+'</strong>'+
      (items.length?'<small>只更改勾选项。已有的其他设置会保留。</small>':'')+
      items.map((item,i)=>'<label class="tick"><input type="checkbox" checked value="'+i+'"><span><b>'+esc(item.label)+'</b>'+
        esc(item.description)+'</span></label>').join('')+
      (manual.length?'<div class="manual-rules">需手动核对<ul>'+manual.slice(0,12).map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>'+
        (manual.length>12?'其余 '+(manual.length-12)+' 处请查看原通知。':'')+'</div>':'')+
      (items.length?'<button type="button" class="standard primary apply-rules">应用所选要求</button>':'');
    if (!items.length) return;
    const apply=find('.apply-rules');
    apply.onclick=()=>{
      const selected=[...preview.querySelectorAll('input:checked')].map(el=>items[Number(el.value)]);
      if (!selected.length) {log('请至少选择一项。',true);return;}
      const next={format:structuredClone(state.format),rules:state.rules};
      applyRequirements(next,selected);
      if (ruleError(next.rules)) {log(ruleError(next.rules),true);return;}
      state.format=next.format;state.rules=next.rules;
      applied();
      const missing=preview.querySelector('.manual-rules');
      original.hidden=false;
      original.querySelector('div').textContent=input.value;
      refresh();preview.hidden=true;
      input.value='';clearInput();
      log('已应用 '+selected.length+' 组要求，可在“排版设置”保存为课程方案。'+(manual.length?'另有 '+manual.length+' 处需手动核对。':''));
      if (missing) {preview.replaceChildren(missing);preview.hidden=false;discard.hidden=false;}
    };
  };
  find('.clear-rules').onclick=()=>{
    state.rules=normalizeRules();
    refresh();changed();log('已清除检查条件，排版和当前文件名不变。');
  };
  for (const el of panel.querySelectorAll('[data-rule]')) el.oninput=()=>{
    if (!el.checkValidity()) return;
    state.rules[el.dataset.rule]=Number(el.value);
    changed();
  };
  type.onchange=()=>{state.rules.target=type.value;changed(true);};
  for (const el of choices) el.onchange=()=>{
    state.rules.sections=choices.filter(c=>c.checked).map(c=>c.dataset.section);
    updateSections();changed();
  };
  order.onchange=()=>{
    state.rules.separator=order.value.match(/[_+ -]/)?.[0]||'_';
    state.rules.order=order.value?order.value.split(state.rules.separator):[];
    fillFields();changed(false,true);
  };
  refresh();
  return {refresh,pending:()=>!!input.value.trim(),focus:()=>{
    const field=[...fields.querySelectorAll('input')].find(el=>!el.value.trim());
    (field||input).focus();
  }};
}
