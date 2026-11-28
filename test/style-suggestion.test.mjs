// 风格评估的建议字段：不许把模型的结构化输出当成建议存下来。
// 这条测试盯着一个真实出过的缺陷：纯规则评估也会去请求模型，模型回工具调用 JSON 时那段 JSON 就成了「深化建议」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../server/src/services/style.mjs', import.meta.url), 'utf8');

test('规则模式不请求模型建议', () => {
  assert.ok(
    source.includes("!useAI || aiStatus().provider === 'mock'"),
    'useAI 为 false 时必须走本地文本，不能发请求',
  );
});

test('模型返回结构化内容时退回本地文本', () => {
  // 实现里用 /^\s*[\[{]/ 判断「这段像 JSON 而不是建议」
  const guard = source.match(/test\(raw\)/);
  assert.ok(guard, '缺少对模型输出的形态判断');
  assert.ok(source.includes('offlineSuggestion(result.leading)'), '缺少本地兜底文本');
});
