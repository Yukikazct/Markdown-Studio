'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

function assertPdfText(file,phrases) {
  const raw=execFileSync('pdftotext',['-enc','UTF-8',file,'-'],{encoding:'utf8'});
  // PDF text runs may split CJK words with layout spaces or use compatibility glyphs.
  const text=raw.normalize('NFKC').replace(/[\s\u200b\u2060]/gu,'');
  const missing=phrases.filter(phrase=>!text.includes(phrase));
  if (missing.length) {
    console.error('PDF 回读片段',JSON.stringify(raw.slice(0,400)));
    console.error(execFileSync('pdffonts',[file],{encoding:'utf8'}).split('\n').slice(0,16).join('\n'));
    assert.fail('PDF 未读到 '+missing.join('、'));
  }
  if (phrases.some(phrase=>!raw.includes(phrase))) console.log('PDF 回读已规范化',JSON.stringify(raw.slice(0,100)));
}

module.exports={assertPdfText};
