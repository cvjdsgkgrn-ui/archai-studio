// Agent 的接缝测试：工具表形状、JSON 解析、循环行为。不起真服务、不连真模型。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, toolSpecs, parseToolCallForTest, summarizeForTest } from '../server/src/services/agent.mjs';

test('工具表：名字唯一、每个都有 description 与 parameters', () => {
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length, '工具名重复');
  for (const t of TOOLS) {
    assert.ok(t.description && t.description.length > 10, t.name + ' 缺 description');
    assert.equal(t.parameters.type, 'object');
    assert.ok(Array.isArray(t.parameters.required), t.name + ' 缺 required');
    assert.equal(typeof t.run, 'function', t.name + ' 缺 run');
  }
});

test('工具规格对外只暴露 name/description/parameters，不泄露 run', () => {
  for (const spec of toolSpecs()) {
    assert.deepEqual(Object.keys(spec).sort(), ['description', 'name', 'parameters']);
  }
});

test('解析工具调用：裸 JSON、围栏 JSON、前后带话都认', () => {
  assert.deepEqual(parseToolCallForTest('{"tool":"list_projects","args":{}}'), { tool: 'list_projects', args: {} });
  assert.deepEqual(
    parseToolCallForTest('好的' + String.fromCharCode(10) + '```json' + String.fromCharCode(10) + '{"tool":"get_project","args":{"projectId":3}}' + String.fromCharCode(10) + '```'),
    { tool: 'get_project', args: { projectId: 3 } },
  );
  assert.deepEqual(parseToolCallForTest('我来看看 {"tool":"read_zoning","args":{"zoningId":2}} 先'), { tool: 'read_zoning', args: { zoningId: 2 } });
});

test('解析工具调用：普通答复、未知工具、坏 JSON 都返回 null', () => {
  assert.equal(parseToolCallForTest('这个项目有两个分区。'), null);
  assert.equal(parseToolCallForTest('{"tool":"not_a_tool","args":{}}'), null);
  assert.equal(parseToolCallForTest('{"tool":'), null);
  assert.equal(parseToolCallForTest(''), null);
});

test('解析工具调用：args 缺失或不是对象时补成空对象', () => {
  assert.deepEqual(parseToolCallForTest('{"tool":"list_projects"}'), { tool: 'list_projects', args: {} });
  assert.deepEqual(parseToolCallForTest('{"tool":"list_projects","args":"x"}'), { tool: 'list_projects', args: {} });
});

test('结果摘要：失败取 error，分区取面积，体块取块数', () => {
  assert.equal(summarizeForTest({ ok: false, result: { error: '项目不存在' } }), '项目不存在');
  assert.equal(summarizeForTest({ ok: true, result: { zoningId: 7, zones: [1, 2], site: { area: 1000 } } }), '分区 7，2 个，1000 ㎡');
  assert.equal(summarizeForTest({ ok: true, result: { massingId: 4, blocks: [1, 2, 3] } }), '体块 4，3 块');
  assert.equal(summarizeForTest({ ok: true, result: [{ id: 1 }] }), '1 条');
});

test('工具表覆盖 11 个能力，含改几何与导出检查', () => {
  const names = TOOLS.map((t) => t.name);
  assert.ok(names.includes('set_block_geometry'), '缺改几何工具');
  assert.ok(names.includes('inspect_exports'), '缺导出检查工具');
  assert.equal(names.length, 11);
});

test('改几何工具的参数必须点明体块名', () => {
  const t = TOOLS.find((x) => x.name === 'set_block_geometry');
  assert.deepEqual(t.parameters.required, ['projectId', 'massingId', 'blockLabel']);
  assert.ok(!t.parameters.required.includes('layers'), '层数应为可选');
});

test('inspect_exports 的说明里点名了 DXF 与 IFC', () => {
  const t = TOOLS.find((x) => x.name === 'inspect_exports');
  assert.ok(t.description.includes('DXF'), '说明里应提到 DXF');
  assert.ok(t.description.includes('IFC'), '说明里应提到 IFC');
});
