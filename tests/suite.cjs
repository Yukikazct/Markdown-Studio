'use strict';
const path=require('node:path');
const {execFileSync}=require('node:child_process');

function desktopSuite(version=require('../package.json').version,env=process.env) {
  const groups=['electron','typing','lifecycle'];
  if (!version.startsWith('2.0.'))groups.push('reading','academic','edge');
  if (!/^2\.[01]\./.test(version))groups.push('privacy','encoding','assets','anchors','incremental');
  for (const test of groups) {
    console.log('\n--- '+test+' ---');
    execFileSync(process.execPath,[path.join(__dirname,test+'.cjs')],{env,stdio:'inherit',timeout:120000});
  }
  console.log('\n✓ '+version+' · '+groups.length+' 组桌面回归全部通过');
}
if (require.main===module)desktopSuite();
module.exports={desktopSuite};
