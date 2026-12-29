'use strict';

const { Menu, app, shell } = require('electron');

function buildMenu(send, create, open, recent, resetRecent) {
  const sep = {type:'separator'};
  const command = (label, accelerator, action, param) => ({
    label, accelerator:accelerator || undefined, click:() => send(action, param)
  });
  const role = (label, role, accelerator) => ({role, label, accelerator});
  const menu = [
    {label: 'Markdown Studio', submenu:[
      role('关于 Markdown Studio', 'about'), sep,
      command('偏好设置…','CmdOrCtrl+,','settings'), sep,
      role('服务','services'), sep, role('隐藏 Markdown Studio','hide'),
      role('隐藏其他','hideOthers'), role('全部显示','unhide'), sep, role('退出 Markdown Studio','quit')
    ]},
    {label:'文件', submenu:[
      {label:'新建',accelerator:'CmdOrCtrl+N',click:()=>create()},
      command('新建窗口','CmdOrCtrl+Shift+N','new'),command('新建标签页','CmdOrCtrl+T','newTab'),
      command('重新打开关闭的文件','CmdOrCtrl+Shift+T','reopen'),
      {label:'打开…',accelerator:'CmdOrCtrl+O',click:()=>open()},
      command('打开文件夹…','CmdOrCtrl+Shift+Alt+O','folder'),
      command('快速打开…','CmdOrCtrl+Shift+O','quickOpen'),
      {label:'最近打开',submenu:[
        ...recent.slice(0,14).map(file=>({label:file,click:()=>open(file)})),
        sep,{label:'清除菜单',click:resetRecent}
      ]},
      {label:'指定编码打开',submenu:[
        ['UTF-8','utf8'],['GB18030 / GBK','gb18030'],['Big5','big5'],['UTF-16 LE','utf16le'],['UTF-16 BE','utf16be']
      ].map(([label,encoding])=>({label,click:()=>open(null,encoding)}))},
      sep,command('保存','CmdOrCtrl+S','save'),command('另存为…','CmdOrCtrl+Shift+S','saveAs'),
      command('另存为 UTF-8 副本…', null, 'saveUtf8'),
      command('从磁盘重新载入', null, 'reloadFile'),
      command('恢复草稿…',null,'recover'),command('浏览历史版本…',null,'versions'),
      command('在访达中显示', 'CmdOrCtrl+Shift+R','reveal'),
      sep, {label:'导出',submenu:[
        ['PDF','pdf','CmdOrCtrl+Alt+P'],['HTML','html'],['图片 (PNG)','png'],['Word (.docx)','docx'],
        ['EPUB','epub'],['OpenDocument (.odt)','odt'],['LaTeX (.tex)','tex'],['纯文本','txt']
      ].map(([title,type,shortcut])=>command(title+'…',shortcut,'export',type))},
      command('打印…','CmdOrCtrl+P','print'),sep,role('关闭窗口','close')
    ]},
    {label:'编辑', submenu:[
      command('撤销','CmdOrCtrl+Z','undo'),command('重做','CmdOrCtrl+Shift+Z','redo'),sep,
      role('剪切','cut'),role('复制','copy'),role('粘贴','paste'),
      role('粘贴并匹配样式','pasteAndMatchStyle','CmdOrCtrl+Shift+V'),
      command('复制为 Markdown','CmdOrCtrl+Shift+C','copyMarkdown'),
      command('复制为 HTML','CmdOrCtrl+Alt+Shift+C','copyHtml'),
      command('复制全文为 Markdown',null,'copyAllMarkdown'),
      command('复制全文为 HTML',null,'copyAllHtml'),
      role('全选','selectAll'),sep,command('查找…','CmdOrCtrl+F','find'),
      command('查找和替换…','CmdOrCtrl+Alt+F','replace'),command('查找下一个','CmdOrCtrl+G','nextMatch'),
      command('查找上一个','CmdOrCtrl+Shift+G','prevMatch'),
      command('在文件夹中查找…','CmdOrCtrl+Shift+F','folderSearch'),
      command('跳转到行…','CmdOrCtrl+Alt+G','gotoLine'),sep,
      command('上移段落','Alt+Up','upLine'), command('下移段落','Alt+Down','downLine'),
      command('选中当前行','CmdOrCtrl+L','selectLine'),command('选中词语','CmdOrCtrl+D','selectWord'),
      command('选中当前格式','CmdOrCtrl+E','selectStyle'),command('跳到所选内容','CmdOrCtrl+J','showCursor'),
      command('删除词语','CmdOrCtrl+Shift+D','deleteWord'),command('复制段落','CmdOrCtrl+Alt+D','duplicate'), command('删除段落','CmdOrCtrl+Shift+K','deleteLine')
    ]},
    {label:'段落',submenu:[
      ...Array.from({length:6},(_,i)=>command('标题 '+(i+1),'CmdOrCtrl+'+(i+1),'heading',i+1)),
      command('正文','CmdOrCtrl+0','heading',0),
      command('提升标题级别','CmdOrCtrl+=','headingUp'),command('降低标题级别','CmdOrCtrl+-','headingDown'),sep,
      command('表格…','CmdOrCtrl+Alt+T','table'),
      command('代码块','CmdOrCtrl+Alt+C','codeBlock'),command('公式块','CmdOrCtrl+Alt+B','mathBlock'),
      command('引用','CmdOrCtrl+Alt+Q','quote'),command('有序列表','CmdOrCtrl+Alt+O','ordered'),
      command('无序列表','CmdOrCtrl+Alt+U','bullet'),command('任务列表','CmdOrCtrl+Alt+X','task'),
      command('切换任务状态','CmdOrCtrl+Enter','toggleTask'),
      command('增加缩进','CmdOrCtrl+]','indent'),command('减少缩进','CmdOrCtrl+[','outdent'),sep,
      command('水平分隔线',null,'rule'),command('内容目录',null,'toc'),
      command('脚注',null,'footnote'), command('图表 (Mermaid)',null,'mermaid')
    ]},
    {label:'格式',submenu:[
      command('粗体','CmdOrCtrl+B','bold'),command('斜体','CmdOrCtrl+I','italic'),
      command('下划线','CmdOrCtrl+U','underline'),command('行内代码','CmdOrCtrl+Shift+`','inlineCode'),
      command('行内公式','CmdOrCtrl+Shift+M','inlineMath'),command('删除线','CmdOrCtrl+Shift+X','strike'),
      command('高亮','CmdOrCtrl+Shift+H','mark'),command('上标',null,'sup'),command('下标',null,'sub'),sep,
      command('超链接…','CmdOrCtrl+K','link'),command('图像…','CmdOrCtrl+Ctrl+I','image'),
      command('清除格式','CmdOrCtrl+\\','unformat')
    ]},
    {label:'视图',submenu:[
      command('显示或隐藏侧边栏','CmdOrCtrl+Shift+L','sidebar'),
      command('大纲','CmdOrCtrl+Ctrl+1','outline'),command('文件树','CmdOrCtrl+Ctrl+3','files'),
      command('文件列表','CmdOrCtrl+Ctrl+2','fileList'),sep,
      command('写作模式',null,'mode','writing'),command('源代码模式','CmdOrCtrl+/','toggleSource'),
      command('阅读模式','CmdOrCtrl+Shift+E','togglePreview'),command('分栏模式',null,'mode','split'),
      command('跳转到章节…','CmdOrCtrl+Shift+J','chapters'),
      command('上一节','CmdOrCtrl+Alt+Left','prevSection'),command('下一节','CmdOrCtrl+Alt+Right','nextSection'),
      command('切换章节书签','CmdOrCtrl+Shift+B','bookmark'),
      command('折叠当前章节','CmdOrCtrl+Alt+[','foldSection'),command('展开所有章节','CmdOrCtrl+Alt+]','expandSections'),sep,
      command('专注模式','F8','focusMode'),command('打字机模式','F9','typewriter'),sep,
      command('实际大小','CmdOrCtrl+Alt+0','zoomReset'),command('放大','CmdOrCtrl+Shift+=','zoomIn'),
      command('缩小','CmdOrCtrl+Shift+-','zoomOut'),role('进入全屏幕','togglefullscreen')
    ]},
    {label:'主题',submenu:[
      command('跟随系统',null,'theme','auto'),command('简白',null,'theme','light'),
      command('纸张',null,'theme','paper'),command('夜间',null,'theme','dark'),
      command('墨蓝',null,'theme','blue')
    ]},
    {label:'窗口',role:'windowMenu',submenu:[role('最小化','minimize'),role('缩放','zoom'),sep,role('显示标签栏','toggleTabBar'),role('上一个标签页','selectPreviousTab'),
      role('下一个标签页','selectNextTab'),role('将标签页移到新窗口','moveTabToNewWindow'),role('合并所有窗口','mergeAllWindows'),sep,role('全部置于顶层','front')]},
    {label:'帮助',role:'help',submenu:[
      command('Markdown 快速入门',null,'manual'),command('图文示例 · 读懂正态分布',null,'example'),
      command('快捷键',null,'shortcuts'),
      {label:'Markdown 语法参考', click:()=>shell.openExternal('https://commonmark.org/help/')},
      {label:'版本 '+app.getVersion(),enabled:false}
    ]}
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
}

function contextMenu(win, params, send) {
  const cmd = (label,action) => ({label, click:()=>send(action)});
  const sep = {type:'separator'};
  const list = [
    ...(params.selectionText ? [{role:'copy',label:'复制'},cmd('复制为 Markdown','copyMarkdown'),
      cmd('复制为 HTML','copyHtml')] : []),
    ...(params.isEditable ? [{role:'cut',label:'剪切'},{role:'paste',label:'粘贴'},sep,
      cmd('粗体','bold'), cmd('斜体','italic'), cmd('行内代码','inlineCode'),cmd('高亮','mark'),
      cmd('超链接…','link'), cmd('图像…','image'),cmd('表格…','table'),sep] : []),
    {role:'selectAll',label:'全选'}
  ];
  Menu.buildFromTemplate(list).popup({window:win});
}

module.exports = {buildMenu,contextMenu};
