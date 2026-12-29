export const placeholder=/【填写：([^\n】]{1,300})】|\b(?:TODO|FIXME|TBD)\b|\{\{[^{}\n]{1,50}\}\}/gi;
export const residue=/\uE200[^\uE201\n]{1,512}\uE201|:contentReference\[oaicite:[^\n]{0,120}?\}\s*|【\d+†[^】\n]{1,120}】|\[citation:\s*\d+\]|\bturn\d+(?:search|file|view|news)\d+\b/gi;
export const containsPlaceholder=s=>s.search(placeholder)>=0;
export const containsArtifact=s=>s.search(residue)>=0;
export function proseStats(content) {
  const prose=content.replace(placeholder,' ').replace(residue,' ').replace(/https?:\/\/\S+/g,' ');
  const han=prose.match(/\p{Script=Han}/gu)?.length||0;
  const words=prose.match(/[a-zA-Z]+(?:[’'-][a-zA-Z]+)*/g)?.length||0;
  return {han,words,total:han+words};
}
