// 真实浏览器走查：不是默认测试（要装 puppeteer、要起浏览器，慢且依赖环境）。
// 用法：
//   PUPPETEER_PATH=/path/to/puppeteer.js node tools/ui-walk.mjs
// 会起一个临时数据目录的服务，用 headless Chromium 走完八阶段，
// 收集控制台错误与失败请求，最后打印汇总。退出码非 0 表示有问题。
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PUPPETEER = process.env.PUPPETEER_PATH || 'puppeteer';
// 浏览器缓存可能不在 ~/.cache（有的机器不可写），允许显式指定。
if (process.env.PUPPETEER_CACHE_DIR) {
  process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR;
}
const projectRoot = path.resolve(import.meta.dirname, '..');

const dir = mkdtempSync(path.join(os.tmpdir(), 'archai-ui-'));
process.env.ARCHAI_DATA_DIR = dir;
const { startServer } = await import(path.join(projectRoot, 'server/src/app.mjs'));
const server = startServer({ port: 0, host: '127.0.0.1' });
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let puppeteer;
try {
  ({ default: puppeteer } = await import(PUPPETEER));
} catch {
  console.error(`找不到 puppeteer：${PUPPETEER}`);
  console.error('临时装一个（不碰项目依赖）：');
  console.error('  cd /tmp && PUPPETEER_CACHE_DIR=/tmp/pptr-cache npm i puppeteer');
  console.error('  PUPPETEER_CACHE_DIR=/tmp/pptr-cache PUPPETEER_PATH=/tmp/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js node tools/ui-walk.mjs');
  server.close();
  process.exit(2);
}

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
const failed = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText}`));

const problems = [];
try {
  await page.goto(base, { waitUntil: 'networkidle2', timeout: 20000 });
  const title = await page.title();
  console.log(`首页：${title}`);

  const project = await page.evaluate(async () => {
    const r = await fetch('/api/v1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'UI 走查',
        brief: '含300座小剧场、100座黑匣子、排练厅、咖啡厅。约3500㎡，地下一层，地上四层。高差约3m。',
        site: '基地 40×25m，南侧临街，南侧退线 5m。',
      }),
    });
    return r.json();
  });

  // 先把分区/体块/风格建出来，这样八阶段页面有东西可渲染、成果包也是完整包。
  await page.evaluate(async (pid) => {
    const post = (p, body) => fetch(`/api/v1${p}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
    });
    await post(`/projects/${pid}/zonings`, {});
    await post(`/projects/${pid}/massings`, {});
    await post(`/projects/${pid}/styles`, { useAI: false });
  }, project.id);

  const stages = ['brief', 'cases', 'debate', 'zoning', 'massing', 'style', 'chain', 'assets', 'agent'];
  for (const stage of stages) {
    errors.length = 0;
    await page.goto(`${base}/#/p/${project.id}/${stage}`, { waitUntil: 'networkidle2', timeout: 20000 });
    await new Promise((r) => setTimeout(r, 300));
    const len = await page.evaluate(() => document.querySelector('#view')?.innerHTML?.length || 0);
    const ok = errors.length === 0 && len > 200;
    console.log(`${ok ? '✓' : '✗'} ${stage.padEnd(8)} html ${String(len).padStart(6)}`);
    if (!ok) problems.push(`${stage}: ${errors[0] || `渲染太短 ${len}`}`);
  }

  // Agent 页单独走一遍：它要调 /agent/tools，并且输入框不提交时不应报错。
  errors.length = 0;
  await page.goto(`${base}/#/p/${project.id}/agent`, { waitUntil: 'networkidle2', timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));
  const agentOk = await page.evaluate(() => {
    const hasInput = Boolean(document.querySelector('#agent-input'));
    const tools = document.querySelectorAll('.agent-tool').length;
    return { hasInput, tools };
  });
  console.log(`${agentOk.hasInput && agentOk.tools > 0 ? '✓' : '✗'} agent     工具 ${agentOk.tools} 个`);
  if (!agentOk.hasInput || !agentOk.tools) problems.push('agent: 输入框或工具清单没渲染');

  for (const [label, hash] of [['项目列表', '#/'], ['设置页', '#/settings']]) {
    errors.length = 0;
    await page.goto(`${base}/${hash}`, { waitUntil: 'networkidle2', timeout: 20000 });
    await new Promise((r) => setTimeout(r, 300));
    const ok = errors.length === 0;
    console.log(`${ok ? '✓' : '✗'} ${label}`);
    if (!ok) problems.push(`${label}: ${errors[0]}`);
  }

  const pkg = await page.evaluate(async (pid) => {
    const r = await fetch(`/api/v1/projects/${pid}/package`);
    return { status: r.status, bytes: (await r.arrayBuffer()).byteLength };
  }, project.id);
  // 完整包应该有分区图、两种 OBJ、属性集等，远大于只有 README 的空包。
  const pkgOk = pkg.status === 200 && pkg.bytes > 5000;
  console.log(`${pkgOk ? '✓' : '✗'} 成果包 ${pkg.bytes} B`);
  if (!pkgOk) problems.push(`成果包 ${pkg.status} ${pkg.bytes} B`);

  if (failed.length) {
    console.log(`\n失败请求 ${failed.length}：`);
    failed.slice(0, 5).forEach((f) => console.log('  ✗', f.slice(0, 140)));
    problems.push(...failed.slice(0, 5));
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${problems.length ? `✗ ${problems.length} 个问题` : '✓ 全部通过'}`);
process.exit(problems.length ? 1 : 0);