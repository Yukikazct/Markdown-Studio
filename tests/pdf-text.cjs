'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

function assertPdfText(file,phrases) {
  const raw=execFileSync('pdftotext',['-enc','UTF-8',file,'-'],{encoding:'utf8'});
  // Ignore PDF layout spacing, but keep the extracted Chinese characters exact.
  const text=raw.replace(/\s/gu,'');
  const missing=phrases.filter(phrase=>!text.includes(phrase));
  if (missing.length) {
    console.error('PDF 回读片段',JSON.stringify(raw.slice(0,400)));
    console.error(execFileSync('pdffonts',[file],{encoding:'utf8'}).split('\n').slice(0,16).join('\n'));
    assert.fail('PDF 未读到 '+missing.join('、'));
  }
}

module.exports={assertPdfText};
