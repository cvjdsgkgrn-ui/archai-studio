// archai-studio 后端入口（零依赖：仅 node:http + node:fs + node:sqlite）
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path, { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.mjs';
import { fetchCase, addCase, listCases, updateCaseCategory } from './crawler/index.mjs';
import { classifyCase } from './classifier/index.mjs';
import { draftDebate, resolveDebate } from './debate/index.mjs';
import { analyzeZoning } from './zoning/index.mjs';
import { getOrCreateChain, appendEntry, exportMarkdown } from './chain/index.mjs';
import { addAsset, listAssets, removeAsset } from './assets/index.mjs';
import { addImage, listCaseImages, storyboard, setImageGroup } from './images/index.mjs';
import { addAttachment, listAttachments, removeAttachment, attachmentById, UPLOAD_DIR } from './attachments/index.mjs';
import { addMemo, listMemoranda, removeMemo, summarizeMemoranda } from './memoranda/index.mjs';
import { scoreStyle, scoreStyleAI } from './style/index.mjs';
import { buildModel } from './modelling/index.mjs';
import { defaultAi, fetchGatewayModels, gatewayKeyFile } from './ai/provider.mjs';
import { getSettings, updateSettings, settingsFile } from './settings/index.mjs';

let ai = defaultAi(getSettings());
const PORT = process.env.PORT || 4310;

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}
function text(res, data) {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(data);
}
function body(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } });
  });
}
function num(p) { const n = Number(p); return Number.isInteger(n) ? n : null; }

// 把抓取到的图片列表入库（自动打底标 + 去重），返回去重后的图片数组
function ingImages(project_id, case_id, imgs) {
  return imgs
    .map((i) => addImage({ case_id, project_id, src: i.src, alt: i.alt || '', context: '' }))
    .map((r) => ({ id: r.id, url: r.url, alt: r.alt, group_type: r.group_type, dup: r.dup }));
}

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.end();

  // ---------- 静态前端（client/ 目录）----------
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const CLIENT_ROOT = path.join(__dirname, '..', '..', 'client');
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
  const uPath = (req.url || '/').split('?')[0];
  // 上传附件静态服务（/uploads/... 例如任务书图片/PDF）
  if (uPath.startsWith('/uploads/')) {
    const decoded = decodeURIComponent(uPath);
    const f = path.join(UPLOAD_DIR, path.basename(decoded));
    if (existsSync(f)) {
      const up_ext = extname(f);
      const up_mime = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
        '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
      }[up_ext] || 'application/octet-stream';
      const data = await readFile(f);
      res.writeHead(200, { 'Content-Type': up_mime });
      return res.end(data);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('not found');
  }

  if (!uPath.startsWith('/api/') && !uPath.startsWith('/api')) {
    let file = path.join(CLIENT_ROOT, uPath === '/' ? 'index.html' : uPath);
    if (!existsSync(file) && !extname(uPath)) file = path.join(CLIENT_ROOT, 'index.html');
    let ext = extname(file);
    if (existsSync(file) && (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.svg' || ext === '.png')) {
      try {
        const data = await readFile(file);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        return res.end(data);
      } catch { /* fallthrough */ }
    }
    // SPA 回退：非 /api 且非已知静态资源 → index.html
    if (existsSync(path.join(CLIENT_ROOT, 'index.html'))) {
      const data = await readFile(path.join(CLIENT_ROOT, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(data);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('前端未构建：请先创建 client/index.html');
  }

  const u = req.url || '/';
  const m = req.method;

  try {
    // 健康检查
    if (m === 'GET' && u === '/api/health') return json(res, 200, { ok: true, ai: ai.provider });

    // 本机免费模型网关：拉模型清单（供设置页展示/选择）。只把清单和 key 存在性给前端，key 明文永不出进程。
    if (m === 'GET' && u === '/api/ai-models') {
      const fg = getSettings().ai?.freeGateway || {};
      const baseUrl = fg.baseUrl || 'http://127.0.0.1:8326/v1';
      const hasKey = !!gatewayKeyFile();
      const r = await fetchGatewayModels(baseUrl);
      return json(res, r.ok ? 200 : 502, {
        ok: r.ok, count: r.count || 0, models: r.models || [], error: r.error || null,
        hasGatewayKey: hasKey, gatewayNote: hasKey ? '网关 key 已就绪（进程内只读，不回显）' : '未找到网关 key（~/.dsh/openai-gateway/api-key）',
      });
    }

    // 设置
    if (m === 'GET' && u === '/api/settings') {
      const s = getSettings();
      if (s.ai && s.ai.apiKey) { s.ai.apiKey = '***'; s._hasKey = true; } else { s.ai.apiKey = ''; s._hasKey = false; }
      s._file = settingsFile();
      return json(res, 200, s);
    }
    if (m === 'PUT' && u === '/api/settings') {
      const b = await body(req);
      if (b === null || typeof b !== 'object' || Array.isArray(b)) return json(res, 400, { error: 'settings 须为对象' });
      const saved = updateSettings(b);
      // 热重建 AI provider（不用重启即生效），真实 Key 仅从环境变量覆盖，不回显明文
      ai = defaultAi(saved);
      const masked = { ...saved };
      if (masked.ai) { masked.ai.apiKey = masked.ai.apiKey ? '***' : ''; }
      return json(res, 200, { ok: true, saved: masked, aiActive: ai.provider, file: settingsFile() });
    }

    // 项目
    if (m === 'GET' && u === '/api/projects') return json(res, 200, db.prepare('SELECT * FROM projects ORDER BY id DESC').all());
    if (m === 'POST' && u === '/api/projects') {
      const b = await body(req);
      if (!b.name) return json(res, 400, { error: 'name 必填' });
      const info = db.prepare('INSERT INTO projects (name, brief, site) VALUES (?, ?, ?)').run(b.name, b.brief || '', b.site || '');
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
      getOrCreateChain(p.id);
      return json(res, 200, p);
    }
    let pm = u.match(/^\/api\/projects\/(\d+)$/);
    if (m === 'GET' && pm) {
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]);
      if (!p) return json(res, 404, { error: 'not found' });
      return json(res, 200, p);
    }
    if (m === 'POST' && pm) {
      const p0 = db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]);
      if (!p0) return json(res, 404, { error: 'not found' });
      const b = await body(req);
      const name = b.name || p0.name;
      const brief = b.brief !== undefined ? b.brief : p0.brief;
      const site = b.site !== undefined ? b.site : p0.site;
      db.prepare('UPDATE projects SET name = ?, brief = ?, site = ? WHERE id = ?').run(name, brief, site, pm[1]);
      return json(res, 200, db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]));
    }

    // 案例
    pm = u.match(/^\/api\/projects\/(\d+)\/cases$/);
    if (m === 'GET' && pm) return json(res, 200, listCases(pm[1]));
    if (m === 'POST' && pm) {
      const b = await body(req);
      const c = addCase({ project_id: pm[1], title: b.title, url: b.url || '', content: b.content || '' });
      const cls = await classifyCase(c, { ai });
      return json(res, 200, updateCaseCategory(c.id, { shape: cls.shape, fn: cls.fn }));
    }
    pm = u.match(/^\/api\/projects\/(\d+)\/cases\/fetch$/);
    if (m === 'POST' && pm) {
      const b = await body(req);
      if (!b.url) return json(res, 400, { error: 'url 必填' });
      const fetched = await fetchCase(b.url);
      const c = addCase({ ...fetched, project_id: pm[1] });
      const cls = await classifyCase(c, { ai });
      const updated = updateCaseCategory(c.id, { shape: cls.shape, fn: cls.fn });
      // 抓取到的正文图片逐张入库（自动打底标 + 去重）
      const imgs = ingImages(pm[1], c.id, fetched.images || []);
      return json(res, 200, { case: updated, images: imgs.length, storyboard: storyboard(c.id) });
    }
    let cm = u.match(/^\/api\/cases\/(\d+)\/classify$/);
    if (m === 'POST' && cm) {
      const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(cm[1]);
      if (!c) return json(res, 404, { error: 'case not found' });
      const cls = await classifyCase(c, { ai });
      return json(res, 200, updateCaseCategory(c.id, { shape: cls.shape, fn: cls.fn }));
    }
    // 案例图片：列表 / 故事板 / 手动改图组
    cm = u.match(/^\/api\/cases\/(\d+)\/images$/);
    if (m === 'GET' && cm) {
      const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(cm[1]);
      if (!c) return json(res, 404, { error: 'case not found' });
      return json(res, 200, listCaseImages(cm[1]));
    }
    cm = u.match(/^\/api\/cases\/(\d+)\/storyboard$/);
    if (m === 'GET' && cm) {
      const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(cm[1]);
      if (!c) return json(res, 404, { error: 'case not found' });
      return json(res, 200, storyboard(cm[1]));
    }
    cm = u.match(/^\/api\/images\/(\d+)\/group$/);
    if (m === 'POST' && cm) {
      const b = await body(req);
      if (!b.group_type) return json(res, 400, { error: 'group_type 必填' });
      return json(res, 200, setImageGroup(cm[1], b.group_type));
    }

    // 辩论
    pm = u.match(/^\/api\/projects\/(\d+)\/debate$/);
    if (m === 'POST' && pm) {
      const b = await body(req);
      const case_ids = Array.isArray(b.case_ids) ? b.case_ids : [];
      const cases = case_ids.length
        ? case_ids.map((i) => db.prepare('SELECT * FROM cases WHERE id = ?').get(i)).filter(Boolean)
        : db.prepare('SELECT * FROM cases WHERE project_id = ?').all(pm[1]);
      const draft = await draftDebate({ direction: b.direction || '', cases, ai });
      const { resolution } = resolveDebate({ direction: b.direction || '', draft });
      const info = db.prepare('INSERT INTO debates (project_id, case_ids, direction, draft, resolution) VALUES (?, ?, ?, ?, ?)')
        .run(pm[1], JSON.stringify(case_ids), b.direction || '', JSON.stringify(draft), resolution);
      const chain = getOrCreateChain(pm[1]);
      appendEntry(chain.id, { type: 'debate', content: `方向「${b.direction || '待定'}」辩论收敛：${resolution}` });
      const row = db.prepare('SELECT * FROM debates WHERE id = ?').get(info.lastInsertRowid);
      row.draft = JSON.parse(row.draft || '[]');
      row.case_ids = JSON.parse(row.case_ids || '[]');
      return json(res, 200, row);
    }

    // 分区
    pm = u.match(/^\/api\/projects\/(\d+)\/zoning$/);
    if (m === 'POST' && pm) {
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]);
      if (!p) return json(res, 404, { error: 'project not found' });
      const { siteAnalysis, zones, svg } = analyzeZoning({ site: p.site, siteName: p.name || '未命名', ai });
      const info = db.prepare('INSERT INTO zonings (project_id, name, analysis, zones, svg) VALUES (?, ?, ?, ?, ?)')
        .run(p.id, `${p.name} 分区草图`, siteAnalysis, JSON.stringify(zones), svg);
      const chain = getOrCreateChain(p.id);
      appendEntry(chain.id, { type: 'zoning', content: `${siteAnalysis} 已生成 ${zones.length} 个功能分区` });
      const row = db.prepare('SELECT * FROM zonings WHERE id = ?').get(info.lastInsertRowid);
      row.analysis = row.analysis;
      row.zones = JSON.parse(row.zones || '[]');
      return json(res, 200, row);
    }
    pm = u.match(/^\/api\/projects\/(\d+)\/zonings$/);
    if (m === 'GET' && pm) return json(res, 200, db.prepare('SELECT * FROM zonings WHERE project_id = ? ORDER BY id DESC').all(pm[1]));

    // 思维链
    pm = u.match(/^\/api\/projects\/(\d+)\/chain$/);
    if (m === 'GET' && pm) return json(res, 200, getOrCreateChain(pm[1]));
    if (m === 'POST' && pm) {
      const b = await body(req);
      const chain = getOrCreateChain(pm[1]);
      return json(res, 200, appendEntry(chain.id, { type: b.type || 'note', content: b.content || '' }));
    }
    cm = u.match(/^\/api\/chain\/(\d+)\/markdown$/);
    if (m === 'GET' && cm) return text(res, exportMarkdown(cm[1]));

    // 素材
    pm = u.match(/^\/api\/projects\/(\d+)\/assets$/);
    if (m === 'GET' && pm) return json(res, 200, listAssets(pm[1]));
    if (m === 'POST' && pm) {
      const b = await body(req);
      if (!b.name) return json(res, 400, { error: 'name 必填' });
      return json(res, 200, addAsset({ project_id: pm[1], name: b.name, kind: b.kind || 'image', path: b.path || '', note: b.note || '' }));
    }
    let am = u.match(/^\/api\/assets\/(\d+)$/);
    if (m === 'DELETE' && am) { removeAsset(am[1]); return json(res, 200, { ok: true }); }

    // 任务书附件（base64 上传 / 列表 / 删除）
    pm = u.match(/^\/api\/projects\/(\d+)\/attachments$/);
    if (m === 'GET' && pm) return json(res, 200, listAttachments(pm[1]));
    if (m === 'POST' && pm) {
      const b = await body(req);
      if (!b.name) return json(res, 400, { error: 'name 必填的附件文件名' });
      const att = await addAttachment({ project_id: pm[1], name: b.name, kind: b.kind || 'file', b64: b.data || '', note: b.note || '' });
      const chain = getOrCreateChain(pm[1]);
      appendEntry(chain.id, { type: 'task', content: `导入任务书附件：${att.name}（${att.kind}）` });
      return json(res, 200, att);
    }
    am = u.match(/^\/api\/attachments\/(\d+)$/);
    if (m === 'DELETE' && am) { removeAttachment(am[1]); return json(res, 200, { ok: true }); }

    // 全局备忘录小册（含 AI 互动）
    pm = u.match(/^\/api\/projects\/(\d+)\/memoranda$/);
    if (m === 'GET' && pm) return json(res, 200, listMemoranda(pm[1]));
    if (m === 'POST' && pm) {
      const b = await body(req);
      if (!b.content) return json(res, 400, { error: 'content 必填' });
      const mem = addMemo({ project_id: pm[1], role: b.role || 'user', content: b.content });
      return json(res, 200, mem);
    }
    pm = u.match(/^\/api\/projects\/(\d+)\/memoranda\/ask$/);
    if (m === 'POST' && pm) {
      const b = await body(req);
      if (!b.content) return json(res, 400, { error: 'content 必填' });
      const context = summarizeMemoranda(pm[1]);
      // AI 互动：结合当前备忘 + 提问给出建议（离线 mock 桩，原位置换真实模型）
      const reply = await ai.generate('memo', { signal: `memo: 就成为建筑助理，就当前备忘与提问给出简洁建议。\n备忘：\n${context || '（暂无备忘）'}\n提问：${b.content}` });
      addMemo({ project_id: pm[1], role: 'user', content: b.content });
      const aiMem = addMemo({ project_id: pm[1], role: 'ai', content: reply });
      return json(res, 200, { question: b.content, answer: reply, ai: aiMem });
    }
    am = u.match(/^\/api\/memoranda\/(\d+)$/);
    if (m === 'DELETE' && am) { removeMemo(am[1]); return json(res, 200, { ok: true }); }

    // 风格探索：离线启发式评分 + AI 建议，落思维链
    pm = u.match(/^\/api\/projects\/(\d+)\/style$/);
    if (m === 'POST' && pm) {
      const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]);
      if (!proj) return json(res, 404, { error: 'project not found' });
      const cases = db.prepare('SELECT * FROM cases WHERE project_id = ?').all(pm[1]);
      const opt = { brief: proj.brief, site: proj.site, cases, enabledDims: getSettings().style?.enabledDims || [] };
      // 真实 AI（非 mock）用语义打分，避免启发式对语义性任务书失效（混合建筑易被拍平）
      let sc = null;
      if (ai && ai.provider !== 'mock') sc = await scoreStyleAI({ ...opt, ai }).catch(() => null);
      if (!sc) sc = scoreStyle(opt);
      const suggestion = await ai.generate('style', { signal: `style: 根据风格倾向 ${sc.leading.join('、')}，给出一条深化设计提示。` });
      const chain = getOrCreateChain(pm[1]);
      appendEntry(chain.id, { type: 'style', content: `风格探索：倾向 ${sc.leading.join('、')}｜${suggestion}` });
      return json(res, 200, { ...sc, suggestion });
    }

    pm = u.match(/^\/api\/projects\/(\d+)\/model$/);
    if (m === 'POST' && pm) {
      const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(pm[1]);
      if (!proj) return json(res, 404, { error: 'project not found' });
      const b = await body(req);
      let zones, blocks;
      // 若前端传了已编辑的 blocks，直接用它重算（改层数/层高后调用）
      if (b && Array.isArray(b.blocks) && b.blocks.length) blocks = b.blocks;
      else {
        const zn = db.prepare('SELECT * FROM zonings WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(pm[1]);
        if (!zn) return json(res, 400, { error: `项目「${proj.name}」还没有分区，请先到「分区」生成草图` });
        zones = typeof zn.zones === 'string' ? JSON.parse(zn.zones) : zn.zones;
      }
      const model = await buildModel({ zones, blocks, brief: proj.brief, siteName: proj.name, ai });
      return json(res, 200, model);
    }

    return json(res, 404, { error: `未找到路由 ${m} ${u}` });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: e.message });
  }
});

export function runServer(port = PORT, cb) {
  const s = server.listen(port, () => {
    const addr = s.address();
    const url = `http://localhost:${addr.port}`;
    console.log(`archai-server 在 ${url}`);
    if (cb) cb(url);
  });
  return s;
}

// 直接执行时启动
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  runServer();
}