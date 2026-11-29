#!/usr/bin/env node
// 概念平面 CLI：只负责参数解析、落盘、打印报告。
//
// 算法全在 server/src/services/plan-concept.mjs —— 之前 CLI 自己复制了一份
// placeEntries，改服务时忘了同步，结果图上主入口还落在卫生间里。
// 现在只有一份实现。

import { writeFileSync } from 'node:fs';
import { buildConceptPlan } from '../server/src/services/plan-concept.mjs';

const args = process.argv.slice(2);
const val = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const out = val('out', '/tmp/plan-concept');

const result = buildConceptPlan({
  roadSide: val('road', 'south'),
  aspect: Number(val('aspect', 1.6)),
  snapDeg: Number(val('snap', 12)),
});

writeFileSync(out + '.svg', result.svg);
writeFileSync(out + '.json', JSON.stringify(result.plan, null, 2));

const r = result.report;
const pct = (v) => v.toFixed(1) + '%';

console.log('场地 ' + r.site.w + '×' + r.site.d + ' = ' + r.site.area + '㎡');
console.log('  功能 ' + r.programArea + ' + 交通 ' + r.circulation + ' + 结构 ' + r.structure + ' + 室外 ' + r.outdoor);
console.log('骨架主轴 ' + r.spine.join(' → ') + '（' + r.spineSource + '）');
console.log('单元块 ' + r.blockCount + '/' + r.programCount + ' | 重叠 ' + r.blockOverlap + ' | 出界 ' + r.blockOutOfBounds + ' | 覆盖 ' + Math.round(r.coverage * 100) + '%');
console.log('吸附：' + r.snapped + ' 条吸成轴向，' + r.keptDiagonal + ' 条保留斜边（' + r.snapRatio + '%）');
console.log('面积偏差 ' + pct(r.areaDeviation) + '（最差 ' + pct(r.worstDeviation) + '）');
console.log('交接：可开门 ' + r.doorwayOk + '/' + r.doorwayTotal + '，仅墙 ' + r.wallOnly + '，不接触 ' + r.unconnected);
console.log('硬交叉 ' + r.hardCrossings);

const problems = [];
if (r.blockOverlap > 0) problems.push(r.blockOverlap + ' 处块重叠');
if (r.blockOutOfBounds > 0) problems.push(r.blockOutOfBounds + ' 处块出界');
if (r.wallOnly > 0) problems.push(r.wallOnly + ' 处强关系只有墙');
if (r.unconnected > 0) problems.push(r.unconnected + ' 处强关系不接触');
if (r.hardCrossings > 0) problems.push(r.hardCrossings + ' 处硬交叉');
console.log('自检: ' + (problems.length ? '⚠ ' + problems.join('；') : '全部通过'));
console.log('已写出 ' + out + '.svg');
console.log(r.hints.join(' '));
