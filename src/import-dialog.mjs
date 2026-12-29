import {pastedMarkdown} from './clipboard.mjs';
import {cleanImport,importLabel} from './import-text.mjs';
import {dialog,request,notice} from './ui.mjs';

// Clipboard HTML is inspected in an inert template. Browser copies of KaTeX
// contain multiple visual/accessible representations of the same equation.
export function importClipboard(data) {
  const plain=data.getData('text/plain'),html=data.getData('text/html');
  if (!html || html.length>4_000_000 || /^ {0,3}(?:#{1,6}\s|\x60{3,}|~{3,}|\|.+\||\$\$|\\\[)/m.test(plain))
    return {text:plain,plain};
  if (!/<(?:table|h[1-6]|strong|em|pre|ol|ul|math|blockquote)\b|data-(?:tex|latex)=/i.test(html)) return {text:plain,plain};
  const tree=document.createElement('template');
  tree.innerHTML=html;
  const fragment=tree.content,formulas=[];
  const token='MDSTUDIO'+crypto.randomUUID().replaceAll('-','')+'M';
  for (const node of fragment.querySelectorAll('script,style,iframe,button,form,object,embed')) node.remove();
  for (const node of fragment.querySelectorAll('.katex-display,.katex,[data-tex],[data-latex],math')) {
    if (!fragment.contains(node) || node.closest('pre,code')) continue;
    const label=node.querySelector('annotation[encoding="application/x-tex"]');
    const tex=(label?.textContent||node.dataset.tex||node.dataset.latex||'').trim();
    if (!tex || tex.length>32000) continue;
    const display=node.matches('.katex-display,.tex-block,[display="block"],[data-display="true"]') || tex.includes('\n');
    const key=token+formulas.length+'Z';
    formulas.push(display?'$$\n'+tex+'\n$$':'\\('+tex+'\\)');
    const holder=document.createElement(display?'p':'span');
    holder.textContent=key;
    node.replaceWith(holder);
  }
  let text=pastedMarkdown(tree.innerHTML);
  if (formulas.length) text=text.replace(new RegExp(token+'(\\d+)Z','g'),(_,index)=>formulas[Number(index)]||'');
  return {text:text.trim()?text:plain,plain,html:!!text,formulas:formulas.length};
}

export async function importDialog(id,initial={text:''}) {
  let payload,source=initial;
  await dialog('粘贴 AI 回答或 Markdown',
    '<div class="import-wrap"><p>从豆包、DeepSeek、Kimi 或其他工具复制回答，在这里按 Ctrl+V。内容只在本机处理。</p>'+
    '<textarea class="import-text" aria-label="粘贴内容" spellcheck="false" placeholder="在这里粘贴文字、公式或表格…"></textarea>'+
    '<div class="import-detail" role="status"></div>'+
    '<div class="import-options"><label><input type="checkbox" name="clean" checked>整理标题和外层 Markdown 围栏</label>'+
    '<button type="button" class="original" hidden>改用纯文本</button></div></div>'+
    '<div class="import-footer"><button type="button" class="standard edit-import">继续编辑</button>'+
    '<button type="button" class="standard primary review-import">检查并排版</button></div>',{
    noActions:true,style:'import-modal',init:(body,modal)=>{
      const find=s=>body.querySelector(s),input=find('textarea'),clean=find('[name=clean]'),detail=find('.import-detail');
      const original=find('.original'),edit=find('.edit-import'),review=find('.review-import');
      let transformed;
      const refresh=()=>{
        const value=input.value;
        const tooBig=value.length>1_000_000;
        transformed=clean.checked && !tooBig?cleanImport(value):{text:value,changes:[]};
        edit.disabled=review.disabled=tooBig || !transformed.text.trim() || value.includes('\0');
        if (tooBig) detail.textContent='内容超过 100 万字符，请改用打开文件。';
        else if (value.includes('\0')) detail.textContent='检测到二进制内容，请改用纯文本。';
        else detail.textContent=[value.trim()?value.replace(/\s/g,'').length.toLocaleString('zh-CN')+' 字符':'尚未粘贴内容',
          source.html?'从网页保留格式':'',source.formulas?'还原 '+source.formulas+' 个公式':'',...transformed.changes].filter(Boolean).join('　');
        original.hidden=!source.html || !source.plain;
      };
      const accept=go=>{
        if (edit.disabled) return;
        const text=transformed.text;
        payload={id,name:importLabel(text),text,review:go};modal.close();
      };
      edit.onclick=()=>accept(false);review.onclick=()=>accept(true);
      input.value=initial.text;
      input.onpaste=e=>{
        if (!e.clipboardData) return;
        const clip=importClipboard(e.clipboardData);
        if (!clip.text) return;
        e.preventDefault();
        const replaceAll=input.selectionEnd-input.selectionStart===input.value.length;
        input.setRangeText(clip.text,input.selectionStart,input.selectionEnd,'end');
        source=replaceAll?clip:{text:input.value};
        refresh();
      };
      original.onclick=()=>{
        input.value=source.plain;
        source={text:input.value};
        refresh();input.focus();
      };
      input.oninput=()=>{source={text:input.value};refresh();};
      input.onkeydown=e=>{
        if (!e.isComposing && e.ctrlKey && e.key==='Enter') {e.preventDefault();accept(true);}
      };
      clean.onchange=refresh;
      refresh();input.focus();
    }
  });
  if (payload) {
    if (new TextEncoder().encode(payload.text).length>2*1024*1024) return notice('内容超过 2 MB，请保存成文件后打开。');
    await request('create',payload);
  }
}
