#!/usr/bin/env node
// 回校接口冒烟：向本地 API 发一次 POST /backcheck，打印状态码与响应体。
// 只发请求、不启动服务；服务没起时打印提示并以 0 退出，避免手动冒烟被误判为失败。
//
// 用法: node scripts/smoke-backcheck.mjs

const url = 'http://127.0.0.1:4399/api/v1/backcheck';

// tests/fixtures 里没有 backcheck 的现成报文（deepen/parity 都属于别的接口），
// 按 docs/backcheck-api.md 内联一份最小 criteria：一条 pct、一条 abs，覆盖两把尺子。
const body = {
  criteria: [
    { label: '墙厚', expected: 200, actual: 204, kind: 'pct', unit: 'mm' },
    { label: '层高', expected: 3000, actual: 3080, kind: 'abs', unit: 'mm' },
  ],
};

let response;
try {
  response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
} catch (error) {
  const reason = error.cause?.code ?? error.name ?? '未知错误';
  console.log(`服务未启动或不可达: ${url} (${reason})`);
  console.log('先启动 API，再执行本脚本。');
  process.exit(0);
}

const text = await response.text();
console.log(`HTTP ${response.status} ${response.statusText}`.trim());

let payload;
try {
  payload = JSON.parse(text);
} catch {
  // 非 JSON 响应按原文打印，便于排查框架层 / 网关的错误报文。
  payload = text;
}
console.log(JSON.stringify(payload, null, 2));

if (!response.ok) process.exitCode = 1;
