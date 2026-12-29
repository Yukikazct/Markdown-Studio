'use strict';

// A second draft of the same fictional exercise. Both drafts go through the
// desktop exporter and the same Word reader as a user-selected document.
const instructions='正文小四宋体，1.5 倍行距，首行缩进两字符。一级标题三号黑体。A4 纸，上下各 2.5 cm，左右各 3 cm。正文 300 至 600 字。按学号_姓名_题目命名。';
const addition='例如，若两个窗口分别服务六成和四成的顾客，平均等候时间分别为五分钟和十分钟，则一位随机顾客的平均等候时间应估计为七分钟。直接平均两个窗口的结果会得到七点五分钟。';
const revised=source=>source.trimEnd()+'\n\n'+addition+'\n';
const filename='00012345_示例同学_如何估计平均等候时间';
module.exports={instructions,revised,filename};
