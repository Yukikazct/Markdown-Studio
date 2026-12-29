// Non-destructive import transforms. Preserve every word and protected code.
// No attempt is made to identify AI authorship or verify a citation's source.
const fence=/^ {0,3}(\x60{3,}|~{3,})(.*)$/;
function closes(line,token) {
  const part=line.trim();
  return part.length>=token.length && part[0]===token[0] && [...part].every(c=>c===token[0]);
}
export function cleanImport(input,{headings=true,unwrap=true}={}) {
  const raw=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const lines=raw.split('\n');
  const changes=[];
  let start=0,end=lines.length-1;
  while (start<=end && !lines[start].trim()) start++;
  while (end>=start && !lines[end].trim()) end--;
  const wrapper=fence.exec(lines[start]||'');
  if (unwrap && wrapper && /^(?:markdown|md|mdown|gfm)$/i.test(wrapper[2].trim()) &&
      end>start+1 && closes(lines[end],wrapper[1])) {
    lines.splice(end,1);lines.splice(start,1);
    changes.push('移除外层 Markdown 围栏');
  }
  if (headings) {
    let token='',math='',count=0;
    for (let i=0;i<lines.length;i++) {
      const line=lines[i];
      if (token) {if (closes(line,token)) token='';continue;}
      if (math) {if (line.trimEnd().endsWith(math)) math='';continue;}
      const head=fence.exec(line);
      if (head) {token=head[1];continue;}
      if (/^\s*(\$\$|\\\[)/.test(line)) {
        const close=line.trim().startsWith('$$')?'$$':'\\]';
        if (!line.trim().slice(2).endsWith(close)) math=close;
        continue;
      }
      if (/^#{1,6}(?=[\p{Script=Han}*])/u.test(line)) {
        lines[i]=line.replace(/^#+/,'$& ');count++;continue;
      }
      const section=/^\*\*((?:[一二三四五六七八九十百]+[、．]|第[一二三四五六七八九十0-9]+[章节]\s*).{1,60}|摘要|结论|参考文献|附录)\*\*\s*$/u.exec(line);
      if (section) {lines[i]='## '+section[1];count++;}
    }
    if (count) changes.push('整理 '+count+' 个标题');
  }
  return {text:lines.join('\n'),changes};
}

export function importLabel(text) {
  const line=text.match(/^#\s+(.+?)\s*$/m)?.[1] || text.split('\n',3).find(s=>s.trim()) || '导入的文稿';
  return [...line.trim().replace(/^#{1,6}\s*|\*{1,2}/g,'')].slice(0,48).join('')||'导入的文稿';
}
