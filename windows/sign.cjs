'use strict';
// Optional Authenticode step for maintainers. Only an explicitly selected
// CurrentUser\My certificate is used. No key files or passwords in the build.
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const id=(process.env.STUDIO_SIGN_CERT_SHA1||'').replace(/\s/g,'').toUpperCase();
const enabled=id.length>0;
const timestamp=process.env.STUDIO_TIMESTAMP_URL||'https://timestamp.digicert.com';
const ts=process.env.STUDIO_SIGNTOOL;
const run=(tool,args)=>execFileSync(tool,args,{windowsHide:true,stdio:'inherit'});
function preflight() {
  if (!enabled && process.env.STUDIO_REQUIRE_SIGNATURE==='1') throw Error('此构建要求 Authenticode 签名，请指定 STUDIO_SIGN_CERT_SHA1。');
  if (!enabled) return;
  if (!/^[0-9A-F]{40}$/.test(id)) throw Error('STUDIO_SIGN_CERT_SHA1 须为证书的 40 位十六进制指纹。');
  if (!ts || !path.isAbsolute(ts) || path.basename(ts).toLowerCase()!=='signtool.exe') throw Error('请将 STUDIO_SIGNTOOL 设为 Windows SDK 的 signtool.exe 绝对路径。');
  const service=new URL(timestamp);
  if (service.protocol!=='https:' || service.username || service.password) throw Error('时间戳服务须使用 HTTPS。');
}
function verify(file) {
  preflight();
  if (!enabled) return;
  run(ts,['verify','/pa','/all',path.resolve(file)]);
}
function sign(file) {
  preflight();
  if (!enabled) return;
  run(ts,['sign','/s','My','/sha1',id,'/fd','SHA256','/tr',timestamp,'/td','SHA256',path.resolve(file)]);
  verify(file);
}
if (require.main===module) {
  if (!enabled || process.argv.length!==3) throw Error('未指定签名证书或目标文件。');
  sign(process.argv[2]);
}
module.exports={preflight,enabled,sign,verify};
