import {parseTable, updateCell, tableText} from './model.mjs';
import {inlineHTML, enhance} from './render.mjs';
import {button} from './icons.mjs';

let pending;
export function flushCell() { pending?.finish(); }
export function resetCell() { pending=null; }
export function pendingText(text) {
  if (!pending) return text;
  const {from,raw,read}=pending;
  return text.slice(0,from)+read()+text.slice(from+raw.length);
}

export function mountTable(container,raw,from,view,handlers) {
  const data=parseTable(raw);
  const {rows,separator,columns}=data;
  const rail=document.createElement('div'),table=document.createElement('table'),scroll=document.createElement('div');
  scroll.className='table-scroll';
  rail.className='table-tools';
  rail.setAttribute('role','toolbar');
  rail.ariaLabel='表格操作';
  container.dataset.tableFrom=String(from);
  container.append(rail,scroll);
  scroll.append(table);
  let row=separator===1?0:1,col=0;
  const setCell=(r,c)=>{
    row=r;col=c;
    table.querySelector('.chosen')?.classList.remove('chosen');
    table.rows[separator===1 && r===0?0:r-1]?.cells[c]?.classList.add('chosen');
    rail.querySelectorAll('[data-side]').forEach(b=>b.classList.toggle('selected',b.dataset.side===data.align[c]));
  };
  const selectNext=(r,c)=>requestAnimationFrame(()=>{
    const next=view.dom.querySelector('[data-table-from="'+from+'"] [data-row="'+r+'"][data-col="'+c+'"]');
    if (next?.isConnected) next.click();
  });
  function change(newRaw, next) {
    if (view.state.sliceDoc(from,from+raw.length)!==raw) return;
    if (newRaw!==raw) view.dispatch({changes:{from,to:from+raw.length,insert:newRaw},
      selection:{anchor:from},userEvent:'input.table'});
    if (next) selectNext(...next);
  }
  function start(cell,r,c) {
    if (cell.querySelector('input.cell-editor')) return;
    if (pending && pending.read()!==pending.raw) {
      const same=pending.from===from;
      const old=pending;
      flushCell();
      if (same) selectNext(r,c);
      else if (old.from<from) return;
      if (same) return;
    } else flushCell();
    setCell(r,c);
    const field=document.createElement('input');
    field.className='cell-editor';field.size=1;
    field.ariaLabel='第 '+(r+1)+' 行，第 '+(c+1)+' 列';
    field.value=rows[r][c];
    const width=cell.offsetWidth;
    cell.style.minWidth=width+'px';
    cell.replaceChildren(field);
    container.classList.add('table-editing');
    const read=()=>updateCell(data,r,c,field.value);
    const finish=(next,override,cancel=false)=>{
      if (pending?.field!==field) return;
      const result=cancel?raw:(override??read());
      pending=null;
      container.classList.remove('table-editing');
      cell.style.minWidth='';
      cell.innerHTML=inlineHTML(rows[r][c])||'<br>';
      enhance(cell);
      change(result,next);
      handlers.pending(false);
    };
    pending={read,finish,field,from,raw};
    field.oninput=()=>handlers.pending(read()!==raw);
    field.onblur=()=>{ if (pending?.field===field) finish(); };
    field.onkeydown=e=>{
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key==='Escape') { e.preventDefault();finish(null,null,true);view.focus();return; }
      if (!['Enter','Tab'].includes(e.key)) return;
      e.preventDefault();
      const move=e.shiftKey?-1:1;
      let y=r,x=c;
      if (e.key==='Enter') y+=move;
      else {
        x+=move;
        if (x<0) {x=columns-1;y--;}
        if (x>=columns) {x=0;y++;}
      }
      if (y===separator) y+=move;
      if (y<0 || (y===0 && separator===0)) { finish(); view.focus(); return; }
      const add=e.key==='Enter'&&(e.metaKey||e.ctrlKey);
      if (y>=rows.length || add) {
        const lines=read().split('\n');
        const index=add?Math.max(separator+1,r+1):rows.length;
        lines.splice(index,0,tableText([Array(columns).fill('')]));
        finish([index,x],lines.join('\n'));
      } else finish([y,x]);
    };
    field.focus({preventScroll:true});field.select();
  }
  const paint=(r,c,cell)=>{
    cell.dataset.row=String(r);cell.dataset.col=String(c);
    if (data.align[c]) cell.style.textAlign=data.align[c];
    cell.innerHTML=inlineHTML(rows[r][c]) || '<br>';
    cell.onpointerdown=e=>{
      if (e.button===0 && !e.target.closest('.cell-editor')) {
        e.preventDefault();
        if (pending && pending.from===from && pending.field.parentElement!==cell) {
          pending.finish([r,c]);
        }
      }
    };
    cell.onclick=e=>{
      if (e.target.closest('a') && (e.metaKey||e.ctrlKey)) return;
      e.preventDefault();start(cell,r,c);
    };
    cell.oncontextmenu=e=>{e.preventDefault();setCell(r,c);container.classList.add('table-editing');};
  };
  for (const [r,values] of rows.entries()) {
    if (r===separator) continue;
    const tr=document.createElement('tr');
    table.append(tr);
    values.forEach((_,c)=>{
      const cell=document.createElement(r===0?'th':'td');
      paint(r,c,cell);tr.append(cell);
    });
  }
  const action=(name,title,fn)=>{
    const b=button(name,title,()=>{
      const current=pending?.from===from ? pending.read() : raw;
      const working=parseTable(current);
      const result=fn(working);
      if (result) {
        if (pending?.from===from) pending.finish(result.next,result.text);
        else change(result.text,result.next);
      }
    });
    b.onmousedown=e=>e.preventDefault();
    rail.append(b);return b;
  };
  action('BetweenHorizontalEnd','在下方插入行',t=>{
    const index=Math.max(row+1,separator+1);
    t.lines.splice(index,0,tableText([Array(columns).fill('')]));
    return {text:t.lines.join('\n'),next:[index,col]};
  });
  action('BetweenVerticalEnd','在右侧插入列',t=>{
    t.rows.forEach((line,i)=>line.splice(col+1,0,i===separator?'---':''));
    return {text:tableText(t.rows),next:[row,col+1]};
  });
  for (const [v,ico,label] of [['left','AlignLeft','左'],['center','AlignCenter','居中'],['right','AlignRight','右']]) {
    action(ico,'本列'+label+'对齐',t=>{
      const align={left:':---',center:':---:',right:'---:'}[v];
      return {text:updateCell(t,separator,col,align)};
    }).dataset.side=v;
  }
  for (const [dir,ico] of [[-1,'ArrowLeft'],[1,'ArrowRight']]) {
    action(ico,dir<0?'左移当前列':'右移当前列',t=>{
      const dest=col+dir;
      if (dest<0||dest>=columns) return;
      for (const line of t.rows) [line[col],line[dest]]=[line[dest],line[col]];
      return {text:tableText(t.rows),next:[row,dest]};
    });
  }
  for (const [dir,ico] of [[-1,'ArrowUp'],[1,'ArrowDown']]) {
    action(ico,dir<0?'上移当前行':'下移当前行',t=>{
      const dest=row+dir;
      if (row<=separator || dest<=separator || dest>=rows.length) return;
      [t.lines[row],t.lines[dest]]=[t.lines[dest],t.lines[row]];
      return {text:t.lines.join('\n'),next:[dest,col]};
    });
  }
  action('Rows2','删除当前行',t=>{
    if (row<=separator || (separator===0 && rows.length<=2)) return;
    t.lines.splice(row,1);
    return {text:t.lines.join('\n')};
  });
  action('Columns2','删除当前列',t=>{
    if (columns<=1) return;
    for (const line of t.rows) line.splice(col,1);
    return {text:tableText(t.rows)};
  });
  const rawBtn=button('CodeXml','编辑表格源码',()=>{flushCell();handlers.goTo(from+1);});
  rawBtn.onmousedown=e=>e.preventDefault();
  rail.append(rawBtn);
  enhance(table);
}
