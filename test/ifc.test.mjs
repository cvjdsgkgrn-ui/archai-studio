// IFC 导出的接缝测试。重点是那三条会静默失败的约束。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toIfc, ifcSummary } from '../server/src/services/ifc.mjs';

const block = {
  id: 'b1', label: '剧场', mW: 10, mD: 8, layers: 2, floorH: 3.6, baseElev: 0,
  insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
  heights: [3.6, 3.6], ox: 5, oy: 3,
};

// 数一个实体有几个逗号分隔的属性（顶层，忽略括号内的）
function attrCount(line) {
  const body = line.slice(line.indexOf('(') + 1, line.lastIndexOf(')'));
  let depth = 0;
  let count = 1;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === '"') { // 跳过带引号的字符串
      i += 1;
      while (i < body.length && body[i] !== '"') i += 1;
    } else if (ch === "'") {
      i += 1;
      while (i < body.length) {
        if (body[i] === "'" && body[i + 1] === "'") { i += 2; continue; }
        if (body[i] === "'") break;
        i += 1;
      }
    } else if (ch === ',' && depth === 0) count += 1;
  }
  return count;
}

test('IFC 有完整头尾', () => {
  const ifc = toIfc({ blocks: [block] }, { name: '测试' });
  assert.ok(ifc.startsWith('ISO-10303-21;'));
  assert.ok(ifc.includes('FILE_SCHEMA'));
  assert.ok(ifc.includes('IFC4'));
  assert.ok(ifc.trimEnd().endsWith('END-ISO-10303-21;'));
});

test('IfcSite 必须是 14 个属性', () => {
  const ifc = toIfc({ blocks: [block] }, { name: 'x' });
  const line = ifc.split('\n').find((l) => l.includes('IFCSITE('));
  assert.ok(line, '缺 IfcSite');
  assert.equal(attrCount(line), 14, 'IfcSite 属性数应为 14，实际 ' + attrCount(line));
});

test('IfcSlab 必须是 9 个属性且含 ObjectType 位', () => {
  const ifc = toIfc({ blocks: [block] }, { name: 'x' });
  const lines = ifc.split('\n').filter((l) => l.includes('IFCSLAB('));
  assert.ok(lines.length >= 1, '缺 IfcSlab');
  for (const line of lines) {
    assert.equal(attrCount(line), 9, 'IfcSlab 属性数应为 9，实际 ' + attrCount(line) + '：' + line.slice(0, 80));
  }
});

test('IfcBuildingStorey 存在且每层一个', () => {
  const ifc = toIfc({ blocks: [block] }, { name: 'x' });
  const storeys = ifc.split('\n').filter((l) => l.includes('IFCBUILDINGSTOREY('));
  // 两层楼板：标高 0 和 3.6 —— 加上 baseElev 0 去重后应为 2 个
  assert.equal(storeys.length, 2, '应有 2 个 Storey，实际 ' + storeys.length);
});

test('中文名走 \\X2\\ 转义而不是裸 UTF-8', () => {
  const ifc = toIfc({ blocks: [{ ...block, label: '剧场' }] }, { name: '街角' });
  assert.ok(ifc.includes('\\X2\\'), '非 ASCII 应转义');
  assert.ok(!/[\u4e00-\u9fff]/.test(ifc), '文件里不该有裸中文');
});

test('属性集带 componentId，可回校', () => {
  const ifc = toIfc({ blocks: [block] }, { name: 'x' });
  assert.ok(ifc.includes('Pset_Archai'));
  assert.ok(ifc.includes('componentId'));
  assert.ok(ifc.includes('b1.slab.0'), 'componentId 应含块 id 与层号');
});

test('摘要数与实际一致', () => {
  const s = ifcSummary({ blocks: [block] });
  assert.equal(s.blocks, 1);
  assert.equal(s.slabs, 2);
  assert.equal(s.storeys, 2);
});

test('同一输入两次导出完全一致（GUID 确定性）', () => {
  const a = toIfc({ blocks: [block] }, { name: 'x' });
  const b = toIfc({ blocks: [block] }, { name: 'x' });
  assert.equal(a, b, '重导应幂等，GUID 不能随机');
});

test('空体块不崩', () => {
  const ifc = toIfc({ blocks: [] }, { name: 'x' });
  assert.ok(ifc.includes('IFCSITE'));
  assert.ok(ifc.trimEnd().endsWith('END-ISO-10303-21;'));
  assert.equal(ifcSummary({ blocks: [] }).slabs, 0);
});
