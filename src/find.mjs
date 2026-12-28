import {search,SearchQuery,getSearchQuery,setSearchQuery,openSearchPanel,closeSearchPanel,
  findNext,findPrevious,replaceAll,replaceNext,searchPanelOpen} from '@codemirror/search';
import {fillIcons} from './icons.mjs';
import {selectionText} from './commands.mjs';

let showReplace=false;
export function findIn(view,replace=false) {
  showReplace=replace;
  const selection=selectionText(view);
  if (selection.length>0 && selection.length<200 && !selection.includes('\n'))
    view.dispatch({effects:setSearchQuery.of(new SearchQuery({search:selection,literal:true}))});
  openSearchPanel(view);
  const panel=view.dom.querySelector('.finder');
  if (!panel) return;
  panel.classList.toggle('expand',replace);
  panel.querySelector('input').focus();
  panel.querySelector('input').select();
}
const panel=view=>{
  const dom=document.createElement('div');
  dom.className='finder'+(showReplace?' expand':'');
  dom.innerHTML='<div><button title="显示替换" data-toggle><i data-icon="ChevronRight" data-size="14"></i></button>'+
    '<input type="text" main-field placeholder="查找" aria-label="查找"><small></small>'+
    '<button data-flag="caseSensitive" title="区分大小写"><i data-icon="CaseSensitive"></i></button>'+
    '<button data-flag="wholeWord" title="完整单词"><i data-icon="WholeWord"></i></button>'+
    '<button data-flag="regexp" title="正则表达式"><i data-icon="Regex" data-size="14"></i></button>'+
    '<button title="上一个" data-prev><i data-icon="ChevronUp"></i></button>'+
    '<button title="下一个" data-next><i data-icon="ChevronDown"></i></button>'+
    '<button title="关闭" data-close><i data-icon="X"></i></button></div>'+
    '<div class="replace-line"><input placeholder="替换为" aria-label="替换为"><button data-once>替换</button><button data-all>全部替换</button></div>';
  fillIcons(dom);
  const [first,second]=dom.querySelectorAll('input'),flags=[...dom.querySelectorAll('[data-flag]')];
  const read=()=>{
    const query=getSearchQuery(view.state);
    first.value=query.search;
    second.value=query.replace;
    flags.forEach(b=>b.classList.toggle('selected',query[b.dataset.flag]));
  };
  function count() {
    const query=getSearchQuery(view.state);
    const total=dom.querySelector('small');
    if (!query.search) {total.textContent='';return;}
    if (!query.valid) {total.textContent='表达式无效';return;}
    let n=0,current=0;
    const cursor=query.getCursor(view.state);
    while (!cursor.next().done && n<5000) {
      n++;
      if (cursor.value.from<=view.state.selection.main.from) current=n;
    }
    total.textContent=n>=5000?'5000+ 处':(n?current+' / '+n:'无结果');
  }
  const update=()=>{
    const args={search:first.value,replace:second.value,literal:true};
    for (const b of flags) args[b.dataset.flag]=b.classList.contains('selected');
    const query=new SearchQuery(args);
    view.dispatch({effects:setSearchQuery.of(query)});
    count();
  };
  first.oninput=second.oninput=update;
  flags.forEach(b=>b.onclick=()=>{b.classList.toggle('selected');update();first.focus();});
  dom.querySelector('[data-toggle]').onclick=()=>{showReplace=dom.classList.toggle('expand');};
  dom.querySelector('[data-close]').onclick=()=>closeSearchPanel(view);
  dom.querySelector('[data-next]').onclick=()=>findNext(view);
  dom.querySelector('[data-prev]').onclick=()=>findPrevious(view);
  dom.querySelector('[data-once]').onclick=()=>replaceNext(view);
  dom.querySelector('[data-all]').onclick=()=>replaceAll(view);
  dom.onkeydown=e=>{
    if (e.isComposing) return;
    if (e.key==='Escape') {e.preventDefault();closeSearchPanel(view);view.focus();}
    if (e.key==='Enter'&&e.target.tagName==='INPUT') {
      e.preventDefault();
      if (e.target===second) replaceNext(view);
      else if (e.shiftKey) findPrevious(view);else findNext(view);
    }
  };
  read();
  return {dom,top:true,mount(){first.focus();first.select();count();},update(u){
    const query=getSearchQuery(u.state);
    if (query!==getSearchQuery(u.startState) && (query.search!==first.value||query.replace!==second.value)) read();
    if (u.selectionSet || u.docChanged || query!==getSearchQuery(u.startState)) count();
  }};
};
export const searchExtension=search({top:true,createPanel:panel});
