'use strict';
function makeBook(count) {
  const text='大纲可以跟着滚动位置标记当前章节。Markdown 文件中的换行、标点与词间空格应该得到保留。阅读长篇笔记时，我们先定位章节，再对照数据和结论。';
  return '# 长文阅读测试\n\n'+Array.from({length:count},(_,i)=>[
    '## 第 '+(i+1)+' 节  阅读与记录',
    (text.repeat(3)+' 示例 **Markdown** 与数据 '+i+'。'),
    '### 笔记 '+(i+1),
    text.repeat(2),
    i%8===0?'```js\nconst title = "第 '+i+' 章";\n```':'- [ ] 阅读并摘录\n- [x] 记录想法',
    i%10===0?'公式 $x^2 + y^2$ 和 $E = mc^2$。':''
  ].join('\n\n')).join('\n\n');
}
module.exports={makeBook};
