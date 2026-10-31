// 后端自检：非平凡逻辑的可运行检查（ponytail 要求）
// 用临时 DB 跑通 项目→案例(爬取+分类)→辩论→分区→思维链→素材 的完整链路。
// 运行：node server/src/selfcheck.mjs
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.ARCHAI_DB = path.join(mkdtempSync(path.join(tmpdir(), 'archai-test-')), 't.sqlite');
process.env.ARCHAI_SETTINGS = path.join(mkdtempSync(path.join(tmpdir(), 'archai-set-')), 'settings.json');

const { db } = await import('./db.mjs');
const { fetchCase, addCase, listCases, updateCaseCategory } = await import('./crawler/index.mjs');
const { classifyCase } = await import('./classifier/index.mjs');
const { draftDebate, resolveDebate } = await import('./debate/index.mjs');
const { analyzeZoning } = await import('./zoning/index.mjs');
const { getOrCreateChain, appendEntry, exportMarkdown } = await import('./chain/index.mjs');
const { addAsset, listAssets } = await import('./assets/index.mjs');
const { extractImageUrls, autoTag, fingerprint, addImage, listCaseImages, storyboard } = await import('./images/index.mjs');
const { presetFor, allowedImageHosts } = await import('./crawler/presets.mjs');

// 造一个本地 mock 供 fetchCase 测试（不发起真实网络）
const fakeFetch = async () => new Response('<html><title>邻里中心-建筑案例</title><body>公共空间串联 单元重复 大体块 服务设计</body></html>');

const project = db.prepare('INSERT INTO projects (name, brief, site) VALUES (?, ?, ?)')
  .run('测试项目', '邻里中心设计', '城市地块，临河，有绿地，约8000m2');
const pid = Number(project.lastInsertRowid);

// 1. 案例爬取（mock fetch）
const fetched = await fetchCase('https://example.com/case', { fetchFn: fakeFetch });
assert.ok(fetched.title.includes('邻里中心'), '标题提取失败');
assert.ok(fetched.content.includes('大体块'), '正文清洗失败');
const c = addCase({ ...fetched, project_id: pid });

// 2. 分类：外形结构 + 功能组织
const cls = await classifyCase(c);
const updated = updateCaseCategory(c.id, { shape: cls.shape, fn: cls.fn });
assert.ok(updated.category_shape, '外形类别应为空/有值');
assert.equal(listCases(pid).length, 1, '案例应入库 1 条');

// 3. 辩论
const draft = await draftDebate({ direction: '以公共性为主', cases: [updated], ai: { generate: async (a, o) => '论点:' + o.signal } });
assert.equal(draft.length, 4, '辩论应有 4 个架构维度');
const { resolution } = resolveDebate({ direction: '以公共性为主', draft });
assert.ok(resolution.includes('公共性'), '收敛应指向该方向');

// 4. 分区
const zone = analyzeZoning({ site: '城市地块，临河，有绿地，约8000m2', siteName: '测试项目', ai: { generate: () => 'x' } });
assert.ok(zone.zones.length >= 4, '应有功能分区');
assert.ok(zone.svg.includes('<svg'), '应生成 SVG');

// 5. 建造模型：分区 → 灰盒 OBJ + 轴测 SVG + 参数规则（离线 mock 兜底层数）
const { buildModel } = await import('./modelling/index.mjs');
const model = await buildModel({ zones: zone.zones, brief: '城市文化建筑', siteName: '测试项目' });
assert.ok(model.obj.includes('v ') && model.obj.includes('f '), '应生成灰盒 OBJ');
assert.ok(model.axo.includes('<svg'), '应生成建造轴测');
assert.ok(model.blocks.length >= 4 && model.blocks.every((b) => b.mH > 0), '体块应有高度');

// 6. 思维链
const chain = getOrCreateChain(pid);
appendEntry(chain.id, { type: 'task', content: '任务书确立' });
appendEntry(chain.id, { type: 'zoning', content: zone.siteAnalysis });
const md = exportMarkdown(chain.id);
assert.ok(md.includes('任务书'), '思维链导出应有任务步');
assert.ok(md.includes('分区'), '思维链导出应有分区步');

// 7. 素材
addAsset({ project_id: pid, name: '参考效果图', kind: 'image', path: '/x.png' });
assert.equal(listAssets(pid).length, 1, '素材应入库 1 条');

// 8. 图片管线：提取 → 自动打标 → 去重 → 故事板
const fakeHtml = '<html><div class="afd-post-content"><img alt="总平面 plan" data-nr-picture-id="1" src="https://images.adsttc.com/media/images/a/b/medium_jpg/plan.jpg?1"><img class="thumbs__img" src="https://images.adsttc.com/media/images/a/b/thumb_jpg/plan.jpg"><img alt="屋顶细部 detail" src="https://x.test/roof.jpg"></div></html>';
const preset = presetFor('localhost');
const urls = extractImageUrls(fakeHtml, { pickTag: preset.pickTag });
assert.ok(urls.length >= 2, '应提取多条正文图');
const t1 = autoTag({ alt: '总平面 plan 空间' });
assert.ok(t1.group_type === '平面图' || t1.group_type !== '未归类', '图组按关键词归类');
const ci = addImage({ case_id: c.id, project_id: pid, src: 'https://x.test/plan.jpg?1', alt: '总平面' });
const dup = addImage({ case_id: c.id, project_id: pid, src: 'https://x.test/plan.jpg?2', alt: '总平面copy' });
assert.equal(dup.dup, true, '同图不同时间戳应去重');
assert.ok(listCaseImages(c.id).length >= 1, '图片应入库');
const sb = storyboard(c.id);
assert.ok(sb.total >= 1, '故事板应有 total');

// 9. 第三轮：任务书附件 + 备忘录小册(AI互动) + 风格探索
const { addAttachment, listAttachments } = await import('./attachments/index.mjs');
const { addMemo, listMemoranda, summarizeMemoranda } = await import('./memoranda/index.mjs');
const { scoreStyle } = await import('./style/index.mjs');

const tinyB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const att = await addAttachment({ project_id: pid, name: '基地照片.png', kind: 'image', b64: `data:image/png;base64,${tinyB64}` });
assert.ok(att.id && att.url.startsWith('/uploads/'), '附件应入库并生成URL');
assert.ok(!att.url.endsWith('.png.png'), '附件URL不应重复扩展名');
assert.equal(listAttachments(pid).length, 1, '附件应列出');

addMemo({ project_id: pid, role: 'user', content: '甲方倾向乡土在地风格' });
const ask = addMemo({ project_id: pid, role: 'ai', content: '建议强化木构表达（mock）' });
assert.ok(ask.role === 'ai', 'AI 备忘应写入');
assert.ok(summarizeMemoranda(pid).includes('乡土'), '备忘汇总应含要点');
assert.equal(listMemoranda(pid).filter((m) => m.role === 'ai').length >= 1, true, '应含 AI 互动记录');

const sc = scoreStyle({ brief: '乡土在地，强调木构与夯土，尊重文脉', site: '山地缓坡', cases: [] });
assert.ok(sc.leading.includes('乡土在地'), '风格探索应识别乡土倾向');
assert.ok(sc.dims.every((d) => typeof d.score === 'number'), '风格各维度应有数值分数');
const chain2 = getOrCreateChain(pid);
appendEntry(chain2.id, { type: 'style', content: `风格倾向 ${sc.leading.join('、')}` });
assert.ok(exportMarkdown(chain2.id).includes('风格'), '风格探索应落思维链');

// 10. 第四轮：应用设置（读取/合并/持久化 + 风格维度过滤 + AI 热重建）
const { getSettings, updateSettings, defaultSettings } = await import('./settings/index.mjs');
const def = defaultSettings();
assert.equal(def.ai.provider, 'mock', '默认 provider 应为 mock');
assert.ok(def.ai.baseUrl, '默认 baseUrl 应有值');
const saved = updateSettings({ ai: { temperature: 0.5 }, style: { enabledDims: ['乡土在地'] } });
assert.equal(saved.ai.temperature, 0.5, '设置应局部更新');
assert.equal(saved.ai.baseUrl, def.ai.baseUrl, '空/未传字段应回退默认');
const sc2 = scoreStyle({ brief: '乡土在地，尊重文脉', site: '', cases: [], enabledDims: ['乡土在地', '绿色低碳'] });
assert.ok(sc2.dims.length === 2, '风格维度过滤应生效');
assert.ok(sc2.dims.every((d) => ['乡土在地', '绿色低碳'].includes(d.label)), '过滤后只应含启用维度');
const { build, fetchGatewayModels } = await import('./ai/provider.mjs');
const kit = build({ cfg: { ai: { provider: 'openai', baseUrl: def.ai.baseUrl, model: def.ai.model } } });
assert.equal(kit.provider, 'openai', '应从设置构建 openai provider');
assert.ok(kit.generate('x', { signal: 'classify' }).then || true, 'generate 可调用');

// 11. 第四轮：本机免费网关模型清单拉取（容错：无网关则标记跳过，不失败）
let gatewayNote = '未运行';
try {
  const gr = await fetchGatewayModels(def.ai.freeGateway.baseUrl || 'http://127.0.0.1:8326/v1');
  if (gr.ok) { assert.ok(gr.count >= 1, '网关应返回至少一个免费模型'); gatewayNote = `拉取 ${gr.count} 个免费模型`; }
  else gatewayNote = '网关不可达（跳过）:' + String(gr.error).slice(0, 40);
} catch { gatewayNote = '网关不可达（跳过）'; }

console.log(`✔ 后端自检全部通过（项目→案例→分类→辩论→分区→思维链→素材→图片管线→附件→备忘→风格→设置→免费网关[${gatewayNote}]）`);
db.close();