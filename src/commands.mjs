import {EditorView} from '@codemirror/view';
import {undo,redo,indentMore,indentLess,moveLineUp,moveLineDown,copyLineDown,deleteLine,selectLine,insertNewlineAndIndent} from '@codemirror/commands';
import {activeBlock,activate,replaceRange,modelField} from './live.mjs';
import {makeTable} from './model.mjs';

const pairs={
  bold:['**','**'],italic:['*','*'],inlineCode:['`','`'],inlineMath:['$','$'],strike:['~~','~~'],
  underline:['<u>','</u>'],mark:['==','=='],sup:['^','^'],sub:['~','~']
};
export function selectionText(view,whole=false) {
  const {from,to}=view.state.selection.main;
  return whole && from===to?view.state.doc.toString():view.state.sliceDoc(from,to);
}
export function wrap(view,left,right) {
  const {state}=view;
  const {from,to}=state.selection.main;
  const text=selectionText(view);
  let a=from,b=to,start=from+left.length;
  let insert=left+text+right,end=start+text.length;
  if (state.sliceDoc(Math.max(0,from-left.length),from)===left && state.sliceDoc(to,to+right.length)===right) {
    a-=left.length;b+=right.length;
    insert=text;start=a;end=a+text.length;
  } else if (text.startsWith(left) && text.endsWith(right) && text.length>=left.length+right.length) {
    insert=text.slice(left.length,-right.length);
    start=from;end=from+insert.length;
  }
  view.dispatch({changes:{from:a,to:b,insert},selection:{anchor:start,head:end},scrollIntoView:true,userEvent:'input.format'});
  view.focus();
}
export function putBlock(view,text,offset=0) {
  const {state}=view;
  const {from,to}=state.selection.main;
  const before=state.sliceDoc(Math.max(from-2,0),from),after=state.sliceDoc(to,to+2);
  const prefix=!before||before.endsWith('\n\n')?'':before.endsWith('\n')?'\n':'\n\n';
  const suffix=after.startsWith('\n\n')?'':after.startsWith('\n')?'\n':'\n\n';
  replaceRange(view,from,to,prefix+text+suffix,from+prefix.length+offset);
}
function formatLines(view,action,value) {
  const {doc,selection}=view.state;
  const {from,to}=selection.main;
  const first=doc.lineAt(from).number,last=doc.lineAt(Math.max(from,to-1)).number;
  const changes=[];
  for (let i=first;i<=last;i++) {
    const l=doc.line(i);
    let prefix='',existing='';
    if (action==='heading') {
      prefix=value?'#'.repeat(value)+' ':'';
      existing=l.text.match(/^ {0,3}#{1,6}(?:\s+|$)/)?.[0]||'';
    } else if (action==='quote') {
      prefix='> '; existing=l.text.match(/^> ?/)?.[0]||'';
    } else {
      prefix=action==='task'?'- [ ] ':action==='ordered'?(i-first+1)+'. ':'- ';
      existing=l.text.match(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/)?.[0]||'';
    }
    if (existing===prefix && action!=='heading' || action==='task' && /\[[xX]\]/.test(existing)) prefix='';
    changes.push({from:l.from,to:l.from+existing.length,insert:prefix});
  }
  const set=view.state.changes(changes);
  view.dispatch({changes:set,selection:{anchor:set.mapPos(from,1),head:set.mapPos(to,1)},userEvent:'input.format'});
  view.focus();
}
function toggleTask(view) {
  const l=view.state.doc.lineAt(view.state.selection.main.head);
  const m=/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(l.text);
  if (m) {
    const from=l.from+m[0].length-2;
    view.dispatch({changes:{from,to:from+1,insert:m[1]===' '?'x':' '},userEvent:'input.task'});
  } else formatLines(view,'task');
}
function leaveBlock(view,block) {
  const {doc}=view.state;
  if (!block) return false;
  if (doc.length===block.to) replaceRange(view,block.to,block.to,'\n\n');
  else activate(view,Math.min(block.to+1,doc.length));
  return true;
}
export function takeAction(view,action,value) {
  if (pairs[action]) {wrap(view,...pairs[action]);return true;}
  const simple={undo,redo,indent:indentMore,outdent:indentLess,upLine:moveLineUp,downLine:moveLineDown,
    duplicate:copyLineDown,selectLine,deleteLine};
  if (simple[action]) {simple[action](view);view.focus();return true;}
  if (['heading','ordered','bullet','task','quote'].includes(action)) {
    formatLines(view,action,value);
    return true;
  }
  const {state}=view;
  const {from,to}=state.selection.main;
  const text=selectionText(view);
  switch (action) {
    case 'headingUp':case 'headingDown': {
      const current=state.doc.lineAt(from).text.match(/^#{1,6}(?=\s|$)/)?.[0].length;
      const next=action==='headingUp'?Math.max(1,(current||2)-1):Math.min(6,(current||0)+1);
      formatLines(view,'heading',next);break;
    }
    case 'showCursor':view.dispatch({effects:EditorView.scrollIntoView(from,{y:'center'})});break;
    case 'selectStyle':case 'selectWord':case 'deleteWord': {
      let range=state.wordAt(from);
      if (action==='selectStyle') {
        const node=state.field(modelField).tree.resolveInner(from,1);
        if (node && node.name!=='Document') range=node;
      }
      if (action==='deleteWord' && from!==to) range={from,to};
      if (range) {
        if (action==='deleteWord') replaceRange(view,range.from,range.to,'');
        else view.dispatch({selection:{anchor:range.from,head:range.to},scrollIntoView:true});
      }
      view.focus();break;
    }
    case 'toggleTask':
      if (!leaveBlock(view,activeBlock(state))) toggleTask(view);
      break;
    case 'codeBlock': putBlock(view,'```\n'+text+'\n```',4);break;
    case 'mathBlock': putBlock(view,'$$\n'+text+'\n$$',3);break;
    case 'mermaid': putBlock(view,'```mermaid\n'+(text||'flowchart LR\n    A[构思] --> B[写作] --> C[发布]')+'\n```');break;
    case 'rule': putBlock(view,'---');break;
    case 'toc': putBlock(view,'[TOC]');break;
    case 'newTable': putBlock(view,makeTable(value.rows,value.cols));break;
    case 'footnote': {
      const n=(state.doc.toString().match(/^\[\^[^\]]+\]:/gm)||[]).length+1;
      const marker='[^'+n+']';
      view.dispatch({changes:[{from:to,insert:marker},{from:state.doc.length,insert:'\n\n'+marker+': '}],
        selection:{anchor:state.doc.length+2*marker.length+4},scrollIntoView:true});
      view.focus();break;
    }
    case 'unformat': {
      const line=state.doc.lineAt(from);
      const plain=(text||line.text).replace(/^(?:#{1,6}\s+|>\s*|[-+*]\s+(?:\[[ xX]\]\s*)?|\d+\.\s+)/gm,'')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/(\*\*|__|~~|==|`|\*)(.*?)\1/g,'$2').replace(/<\/?(?:u|b|i|mark|sup|sub)>/gi,'');
      replaceRange(view,text?from:line.from,text?to:line.to,plain);break;
    }
    default:return false;
  }
  return true;
}
export function enterLive(view) {
  const {state}=view,{from,to,empty}=state.selection.main;
  const l=state.doc.lineAt(from);
  const left=l.text.slice(0,from-l.from);
  const active=activeBlock(state);
  if (view.composing || !empty) return false;
  if (left===l.text && (!active || active.from===l.from)) {
    const code=/^(\s*)(`{3,}|~{3,})([^`~]*)$/.exec(left);
    const following=l.number<state.doc.lines?state.doc.line(l.number+1).text:'';
    if (code && !following.includes(code[2])) {
      replaceRange(view,from,to,'\n\n'+code[1]+code[2]+'\n\n',from+1);return true;
    }
    if (/^\s*\$\$\s*$/.test(left) && following.trim()!=='$$') {
      replaceRange(view,from,to,'\n\n$$\n\n',from+1);return true;
    }
    if (/^\|(?:[^|]*\|)+\s*$/.test(left) && !/^\|[\s:-]+\|/.test(following)) {
      const count=left.trim().slice(1,-1).split(/(?<!\\)\|/).length;
      const table='\n| '+Array(count).fill('---').join(' | ')+' |\n| '+Array(count).fill('').join(' | ')+' |\n\n';
      replaceRange(view,from,to,table);
      requestAnimationFrame(()=>view.dom.querySelector('[data-table-from="'+l.from+'"] td')?.click());
      return true;
    }
  }
  if (active) return insertNewlineAndIndent(view);
  const list=left.match(/^(\s*(?:>\s*)*)([-+*]|\d+[.)])([ \t]+)(\[[ xX]\]\s*)?/);
  const quote=left.match(/^( {0,3}(?:>\s*)+)/);
  if (list||quote) {
    const m=list||quote;
    if (left===m[0] && from===l.to) {
      const replacement=list?list[1].replace(/ {2}$/,''):quote[0].replace(/>\s*$/,'');
      replaceRange(view,l.from,l.to,replacement);return true;
    }
    const next=list?list[1]+list[2].replace(/^\d+/,s=>String(+s+1))+list[3]+(list[4]?'[ ] ':''):quote[0];
    replaceRange(view,from,to,'\n'+next);
    return true;
  }
  const count=!l.text.length || !left || (to===l.to && /\n\n/.test(state.sliceDoc(to,to+2)))?1:2;
  replaceRange(view,from,to,'\n'.repeat(count));return true;
}
function backspace(view) {
  if (!view.state.selection.main.empty||view.composing||activeBlock(view.state)) return false;
  const pos=view.state.selection.main.head,l=view.state.doc.lineAt(pos);
  const left=l.text.slice(0,pos-l.from);
  if (/^(?:#{1,6}\s+|>\s*|\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?)$/.test(left)) {
    replaceRange(view,l.from,pos,'');return true;
  }
  if (pos===l.from && l.number>2 && view.state.doc.line(l.number-1).length===0 && l.length>0) {
    replaceRange(view,pos-2,pos,'');return true;
  }
  return false;
}
export const writingKeys=[
  {key:'Enter',run:enterLive},
  {key:'Shift-Enter',run:view=>{
    if (activeBlock(view.state)) return insertNewlineAndIndent(view);
    const {from,to}=view.state.selection.main;replaceRange(view,from,to,'  \n');return true;
  }},
  {key:'Escape',run:view=>{
    const block=activeBlock(view.state);
    if (block) {activate(view,block.from);return true;}
    return false;
  }},
  {key:'Backspace',run:backspace},
  {key:'Tab',run:view=>{
    const l=view.state.doc.lineAt(view.state.selection.main.from);
    if (/^\s*(?:[-*+]|\d+[.)]|>)/.test(l.text)||!view.state.selection.main.empty) return indentMore(view);
    const from=view.state.selection.main.from;
    replaceRange(view,from,from,'    ');return true;
  }},
  {key:'Shift-Tab',run:indentLess}
];
