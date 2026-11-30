// API v1 路由表：这里只做参数校验和调用服务，业务逻辑留在 services/。
import { config } from './config.mjs';
import { readBody, readJson, sendFile, downloadResponse, rawResponse, HttpError, badRequest } from './http.mjs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { Router, intParam } from './router.mjs';
import { getPublicSettings, getSettings, updateSettings } from './services/settings.mjs';
import { resolveAiConfig } from './ai.mjs';
import { aiStatus, testConnection, listGatewayModels } from './ai.mjs';
import {
  listProjects, createProject, getProject, updateProject, deleteProject, projectOverview,
} from './services/projects.mjs';
import {
  listCases, getCaseDetail, createCase, createFromUrl, updateCase, removeCase, applyClassification,
} from './services/cases.mjs';
import { storyboard, listCaseImages, updateImage, removeImage, ensureImageFile } from './services/images.mjs';
import { createDebate, listDebates, getDebate, removeDebate, DIMENSIONS } from './services/debate.mjs';
import {
  createZoning, saveConceptZoning, listZonings, getZoning, updateZoning, deleteZoning, duplicateZoning, ZONE_KINDS,
} from './services/zoning.mjs';
import {
  createMassing, listMassings, getMassing, updateMassing, deleteMassing, massingExports, siteOfMassing,
} from './services/massing.mjs';
import { STYLE_DIMS, createStyle, listStyles, removeStyle } from './services/style.mjs';
import { buildSection } from './services/section.mjs';

// 空串 / 纯空白当作「没给」，回退到项目里的那份，避免静默使用兜底值。
function trimOr(value, fallback) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || fallback;
}
import { listComponentTypes } from './services/components.mjs';
import { listChain, appendEntry, removeEntry, exportMarkdown, CHAIN_KINDS } from './services/chain.mjs';
import { buildPackageZip } from './services/package.mjs';
import { listAssets, createAsset, updateAsset, removeAsset, ASSET_KINDS } from './services/assets.mjs';
import {
  listAttachments, saveAttachment, removeAttachment, getAttachment, readAttachmentText,
} from './services/attachments.mjs';
import { listMemoranda, addMemo, askMemo, updateMemo, removeMemo } from './services/memoranda.mjs';
import { runAgent, toolSpecs } from './services/agent.mjs';
import { skillInfo } from './services/skill.mjs';
import { toDxf, dxfSummary } from './services/dxf.mjs';
import { toIfc, ifcSummary } from './services/ifc.mjs';
import { facadeSummary, facadeToObj } from './services/facade.mjs';
import { facadeSvg } from './services/facade-svg.mjs';
import { checkUpdate } from './services/update.mjs';
import { buildBackupZip } from './services/backup.mjs';
import { GROUP_DEFS } from './services/images.mjs';
import { SHAPE_DIMS, FUNCTION_DIMS } from './services/classifier.mjs';
import { STAGES } from './stages.mjs';

function ensureProject(id) {
  return getProject(id);
}

// 文件名走请求头，浏览器会按 RFC 5987 做百分号编码；但头部也可能带裸 `%` 或半截转义，
// decodeURIComponent 遇到这种会抛 URIError，整个上传变成 500。解不开就按原文用。
function decodeFileName(raw) {
  const text = String(raw || '');
  if (!text) return '';
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function buildRouter(meta) {
  const r = new Router();

  r.get('/api/v1/health', () => ({
    ok: true,
    version: meta.version,
    uptime: Math.round(process.uptime()),
    ai: aiStatus(),
    db: 'sqlite',
    // 数据实际落在哪：设置页要能显示真路径，而不是写死 server/data。
    dataDir: config.dataDir,
  }));

  r.get('/api/v1/meta', () => ({
    version: meta.version,
    stages: STAGES,
    styleDims: STYLE_DIMS.map(({ key, label }) => ({ key, label })),
    shapeDims: SHAPE_DIMS.map((d) => d.label),
    functionDims: FUNCTION_DIMS.map((d) => d.label),
    zoneKinds: Object.entries(ZONE_KINDS).map(([key, v]) => ({ key, label: v.label })),
    componentTypes: listComponentTypes(),
    imageGroups: GROUP_DEFS.map(({ key, label }) => ({ key, label })),
    chainKinds: CHAIN_KINDS,
    assetKinds: ASSET_KINDS,
    debateDimensions: DIMENSIONS,
  }));

  // ---------- 设置 ----------
  r.get('/api/v1/settings', () => getPublicSettings());
  r.put('/api/v1/settings', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateSettings(body);
  });
  r.post('/api/v1/settings/ai/test', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return testConnection(body);
  });
  r.get('/api/v1/gateway/models', () => listGatewayModels());

  // ---------- 项目 ----------
  r.get('/api/v1/projects', (ctx) => listProjects({ includeArchived: ctx.query.get('archived') === '1' }));
  r.post('/api/v1/projects', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return createProject(body);
  });
  r.get('/api/v1/projects/:id', (ctx) => getProject(intParam(ctx.params.id)));
  r.patch('/api/v1/projects/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateProject(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/projects/:id', (ctx) => deleteProject(intParam(ctx.params.id)));
  r.get('/api/v1/projects/:id/overview', (ctx) => projectOverview(intParam(ctx.params.id)));

  // ---------- 思维链 ----------
  r.get('/api/v1/projects/:id/chain', (ctx) => {
    ensureProject(intParam(ctx.params.id));
    return { entries: listChain(intParam(ctx.params.id)) };
  });
  r.post('/api/v1/projects/:id/chain', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    if (!String(body.body || '').trim()) throw new HttpError(400, '记录内容不能为空');
    return appendEntry(projectId, body);
  });
  r.delete('/api/v1/chain/:id', (ctx) => removeEntry(intParam(ctx.params.id)));
  r.get('/api/v1/projects/:id/chain/export', (ctx) => {
    const projectId = intParam(ctx.params.id);
    const project = ensureProject(projectId);
    return downloadResponse(exportMarkdown(projectId, project.name), `${project.name}-思维链.md`, 'text/markdown; charset=utf-8');
  });

  // ---------- 成果包 ----------
  r.get('/api/v1/projects/:id/package', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    const project = ensureProject(projectId);
    const pack = buildPackageZip(project);
    return rawResponse(pack.zip, 'application/zip', {
      'Content-Disposition': `attachment; filename="package.zip"; filename*=UTF-8''${encodeURIComponent(pack.name)}`,
      'Cache-Control': 'no-store',
      'X-Package-Missing': encodeURIComponent(pack.missing.join(' | ')),
    });
  });

  // ---------- 案例 ----------
  r.get('/api/v1/projects/:id/cases', (ctx) => {
    ensureProject(intParam(ctx.params.id));
    return listCases(intParam(ctx.params.id));
  });
  r.post('/api/v1/projects/:id/cases', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createCase(projectId, body);
  });
  r.post('/api/v1/projects/:id/cases/fetch', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    const url = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(url)) throw new HttpError(400, '请输入 http(s) 开头的网页链接');
    return createFromUrl(projectId, url);
  });
  r.get('/api/v1/cases/:id', (ctx) => getCaseDetail(intParam(ctx.params.id)));
  r.patch('/api/v1/cases/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateCase(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/cases/:id', (ctx) => removeCase(intParam(ctx.params.id)));
  r.post('/api/v1/cases/:id/classify', (ctx) => applyClassification(intParam(ctx.params.id)));
  r.get('/api/v1/cases/:id/images', (ctx) => listCaseImages(intParam(ctx.params.id)));
  r.get('/api/v1/cases/:id/storyboard', (ctx) => storyboard(intParam(ctx.params.id)));

  // ---------- 图片 ----------
  r.patch('/api/v1/images/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateImage(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/images/:id', (ctx) => removeImage(intParam(ctx.params.id)));
  r.get('/api/v1/images/:id/file', async (ctx) => {
    const image = await ensureImageFile(intParam(ctx.params.id));
    await sendFile(ctx.res, image.cache_path, { filename: image.alt || 'image' });
  });

  // ---------- 辩论 ----------
  r.get('/api/v1/projects/:id/debates', (ctx) => listDebates(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/debates', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createDebate(projectId, { direction: body.direction, caseIds: body.case_ids });
  });
  r.get('/api/v1/debates/:id', (ctx) => getDebate(intParam(ctx.params.id)));
  r.delete('/api/v1/debates/:id', (ctx) => removeDebate(intParam(ctx.params.id)));

  // ---------- 分区 ----------
  r.get('/api/v1/projects/:id/zonings', (ctx) => listZonings(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/zonings', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    const project = ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createZoning(projectId, {
      // 空串也算「没给」：清空输入框再点生成时，body.site 是 ''，早先会绕过回退，
      // 基地尺寸静默落到兜底 80×60，而项目任务书里明明写着基地尺寸。
      site: trimOr(body.site, project.site),
      brief: trimOr(body.brief, project.brief),
      siteData: body.site_data || project.site_data || {},
      useAI: Boolean(body.use_ai),
      name: body.name || '',
    });
  });
  // 概念平面（ADR-0013）：骨架驱动的四步管线，与上面的递归二分分区并存。
  // 只读计算，不落库 —— 先验证算法，存储留到后续。
  r.post('/api/v1/plan/concept', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    const { buildConceptPlan } = await import('./services/plan-concept.mjs');
    // 项目里的真实基地尺寸与功能表：概念平面早先只按功能面积反推场地，
    // 算出来的 84.85×53.03 和任务书的 85.5×53.5 是两块地。
    const project = body.project_id ? ensureProject(intParam(body.project_id, 'project_id')) : null;
    let result;
    try {
      result = buildConceptPlan({
        program: body.program,
        roadSide: body.road_side || project?.site_data?.street,
        aspect: body.aspect || (project?.site_data?.width && project?.site_data?.depth
          ? Number(project.site_data.width) / Number(project.site_data.depth)
          : undefined),
        snapDeg: body.snap_deg,
        mustPass: body.must_pass,
        siteW: body.site_w || project?.site_data?.width,
        siteD: body.site_d || project?.site_data?.depth,
        siteArea: body.site_area,
      });
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    return { report: result.report, svg: result.svg, plan: result.plan };
  });

  // 概念平面落到库里：算完存成一份普通分区，体块就能接着用。
  // 之前这条管线只读计算，算完就没了，八阶段走到第 5 步接不上。
  r.post('/api/v1/projects/:id/zonings/concept', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    const project = ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    const { buildConceptPlan } = await import('./services/plan-concept.mjs');
    let concept;
    try {
      concept = buildConceptPlan({
        program: body.program,
        // 任务书里的「观众厅 620㎡」这类清单要能进概念平面，否则永远排的是内置剧场表。
        brief: trimOr(body.brief, project.brief),
        roadSide: body.road_side || project.site_data?.street,
        aspect: body.aspect,
        snapDeg: body.snap_deg,
        mustPass: body.must_pass,
        siteW: project.site_data?.width,
        siteD: project.site_data?.depth,
      });
    } catch (err) {
      // 排不出单元是输入不适用，不是服务器故障 —— 回 400 并把原因说清楚。
      throw new HttpError(400, err.message);
    }
    return saveConceptZoning(projectId, {
      site: trimOr(body.site, project.site),
      brief: trimOr(body.brief, project.brief),
      siteData: body.site_data || project.site_data || {},
      name: body.name || '',
    }, concept);
  });

  r.get('/api/v1/zonings/:id', (ctx) => getZoning(intParam(ctx.params.id)));
  r.patch('/api/v1/zonings/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateZoning(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/zonings/:id', (ctx) => deleteZoning(intParam(ctx.params.id)));
  r.post('/api/v1/zonings/:id/duplicate', (ctx) => duplicateZoning(intParam(ctx.params.id)));
  r.get('/api/v1/zonings/:id/svg', (ctx) => {
    const zoning = getZoning(intParam(ctx.params.id));
    return downloadResponse(zoning.svg, `${zoning.name || '分区'}.svg`, 'image/svg+xml; charset=utf-8');
  });

  // ---------- 体块 ----------
  r.get('/api/v1/projects/:id/massings', (ctx) => listMassings(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/massings', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    const project = ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createMassing(projectId, {
      zoningId: body.zoning_id ? intParam(body.zoning_id, 'zoning_id') : null,
      blocks: Array.isArray(body.blocks) ? body.blocks : null,
      name: body.name || '',
      useAI: Boolean(body.use_ai),
      brief: project.brief || '',
    });
  });
  r.get('/api/v1/massings/:id', (ctx) => getMassing(intParam(ctx.params.id)));
  r.patch('/api/v1/massings/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateMassing(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/massings/:id', (ctx) => deleteMassing(intParam(ctx.params.id)));
  r.get('/api/v1/massings/:id/obj', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const out = massingExports(massing);
    // ?mode=envelope 拿 8 点 6 面版本；默认逐层出块（与 GFA 口径一致）。
    if (ctx.query.get('mode') === 'envelope') {
      return downloadResponse(out.objEnvelope, `${massing.name || 'massing'}-包络.obj`, 'text/plain; charset=utf-8');
    }
    return downloadResponse(out.obj, `${massing.name || 'massing'}.obj`, 'text/plain; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/section', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const site = siteOfMassing(massing);
    // ?dir=ew 拿东西向；默认自动选能切到最多体块的方向。
    const dir = ctx.query.get('dir');
    const out = buildSection(massing.blocks, site, massing.name || '剖面', dir ? { direction: dir } : {});
    return downloadResponse(out.svg, `${massing.name || 'massing'}-剖面-${out.direction}.svg`, 'image/svg+xml; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/axo', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const out = massingExports(massing);
    return downloadResponse(out.axo, `${massing.name || 'massing'}-轴测.svg`, 'image/svg+xml; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/rules', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const out = massingExports(massing);
    return downloadResponse(JSON.stringify(out.rules, null, 2), `${massing.name || 'massing'}-规则.json`, 'application/json; charset=utf-8');
  });

  // 深化出口：DXF / IFC 由 Node 手写，装完就能用，不依赖 Python。
  r.get('/api/v1/massings/:id/dxf', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const site = siteOfMassing(massing);
    const dxf = toDxf(massing, site);
    return downloadResponse(dxf, `${massing.name || 'massing'}.dxf`, 'application/dxf; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/ifc', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const project = getProject(massing.project_id) || {};
    const ifc = toIfc(massing, { name: project.name || massing.name || 'ArchAI' });
    return downloadResponse(ifc, `${massing.name || 'massing'}.ifc`, 'application/x-step; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/export-summary', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const site = siteOfMassing(massing);
    return {
      dxf: dxfSummary(massing, site),
      ifc: ifcSummary(massing),
      obj: { blocks: (massing.blocks || []).length },
    };
  });

  // 参数化表皮：派生视图，不改体块。同一套参数永远出同一套面片。
  r.get('/api/v1/massings/:id/facade', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const q = ctx.query;
    const params = {
      style: q.get('style') || undefined,
      sp: q.get('sp') || undefined,
      dmax: q.get('dmax') || undefined,
      wdir: q.get('wdir') || undefined,
      lw: q.get('lw') || undefined,
      lz: q.get('lz') || undefined,
    };
    return facadeSummary(massing.blocks, params);
  });
  r.get('/api/v1/massings/:id/facade/svg', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const site = siteOfMassing(massing);
    const q = ctx.query;
    const params = {
      style: q.get('style') || undefined,
      sp: q.get('sp') || undefined,
      dmax: q.get('dmax') || undefined,
      wdir: q.get('wdir') || undefined,
    };
    const svg = facadeSvg(massing.blocks, site, params, massing.name || '表皮');
    return rawResponse(svg, 'image/svg+xml; charset=utf-8');
  });
  r.get('/api/v1/massings/:id/facade/obj', (ctx) => {
    const massing = getMassing(intParam(ctx.params.id));
    const q = ctx.query;
    const params = {
      style: q.get('style') || undefined,
      sp: q.get('sp') || undefined,
      dmax: q.get('dmax') || undefined,
      wdir: q.get('wdir') || undefined,
    };
    const out = facadeToObj(massing.blocks, params, massing.name || 'facade');
    return downloadResponse(out.obj, `${massing.name || 'massing'}-表皮-${out.params.style}.obj`, 'text/plain; charset=utf-8');
  });

  // ---------- 风格 ----------
  r.get('/api/v1/projects/:id/styles', (ctx) => listStyles(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/styles', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createStyle(projectId, { useAI: body.use_ai !== false });
  });
  r.delete('/api/v1/styles/:id', (ctx) => removeStyle(intParam(ctx.params.id)));

  // ---------- 素材 ----------
  r.get('/api/v1/projects/:id/assets', (ctx) => listAssets(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/assets', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return createAsset(projectId, body);
  });
  r.patch('/api/v1/assets/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateAsset(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/assets/:id', (ctx) => removeAsset(intParam(ctx.params.id)));

  // ---------- 附件（原始字节上传） ----------
  r.get('/api/v1/projects/:id/attachments', (ctx) => listAttachments(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/attachments', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const rawName = ctx.query.get('name') || decodeFileName(ctx.req.headers['x-file-name']);
    const note = ctx.query.get('note') || '';
    const buffer = await readBody(ctx.req, config.uploadLimit);
    return saveAttachment(projectId, {
      name: rawName,
      mime: String(ctx.req.headers['content-type'] || ''),
      buffer,
      note,
    });
  });
  r.get('/api/v1/attachments/:id/file', async (ctx) => {
    const row = getAttachment(intParam(ctx.params.id));
    const download = ctx.query.get('download') === '1';
    await sendFile(ctx.res, row.file, { download, filename: row.name });
  });
  r.get('/api/v1/attachments/:id/text', async (ctx) => {
    const text = await readAttachmentText(intParam(ctx.params.id));
    return rawResponse(text, 'text/plain; charset=utf-8');
  });
  r.delete('/api/v1/attachments/:id', (ctx) => removeAttachment(intParam(ctx.params.id)));

  // ---------- 备忘录 ----------
  r.get('/api/v1/projects/:id/memoranda', (ctx) => listMemoranda(intParam(ctx.params.id)));
  r.post('/api/v1/projects/:id/memoranda', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return addMemo(projectId, body);
  });
  r.post('/api/v1/projects/:id/memoranda/ask', async (ctx) => {
    const projectId = intParam(ctx.params.id);
    ensureProject(projectId);
    const body = await readJson(ctx.req, config.jsonLimit);
    return askMemo(projectId, body);
  });
  r.patch('/api/v1/memoranda/:id', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    return updateMemo(intParam(ctx.params.id), body);
  });
  r.delete('/api/v1/memoranda/:id', (ctx) => removeMemo(intParam(ctx.params.id)));
  // Agent：模型决定调哪个工具，工具全在服务端确定性执行。
  r.get('/api/v1/agent/tools', () => ({ tools: toolSpecs(), skill: skillInfo() }));
  // ---------- 账号：注册 / 登录 / 退出 ----------
  // 密码只存 scrypt 哈希；注册要邮箱验证码；同 IP 限流，挡批量注册。
  r.post('/api/v1/account/send-code', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw badRequest('邮箱格式不对');

    const settings = getSettings();
    const baseUrl = String(settings.account?.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new HttpError(500, '未配置账号服务地址', 'not_configured');

    let res;
    try {
      res = await fetch(baseUrl + '/account/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new HttpError(502, '连不上账号服务：' + err.message, 'network');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new HttpError(res.status, (data && data.error && data.error.message) || '发送失败', 'send_code_failed');
    return { ok: true, ...(data && data.devCode ? { devCode: data.devCode } : {}) };
  });

  r.post('/api/v1/account/register', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const code = String(body.code || '').trim();
    if (!email || !password || !code) throw badRequest('邮箱、密码、验证码都要填');

    const settings = getSettings();
    const baseUrl = String(settings.account?.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new HttpError(500, '未配置账号服务地址', 'not_configured');

    let res;
    try {
      res = await fetch(baseUrl + '/account/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, code }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      throw new HttpError(502, '连不上账号服务：' + err.message, 'network');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new HttpError(res.status, (data && data.error && data.error.message) || '注册失败', (data && data.error && data.error.code) || 'register_failed');
    }
    if (!data || !data.token) throw new HttpError(502, '账号服务没有返回令牌', 'bad_response');

    updateSettings({
      ai: { provider: 'account' },
      account: { token: data.token, plan: data.plan || 'free', activatedAt: new Date().toISOString() },
    });
    return { ready: true, email, balance: data.balance || 0, plan: data.plan || 'free', status: 'active' };
  });

  r.post('/api/v1/account/login', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) throw badRequest('邮箱和密码都要填');

    const settings = getSettings();
    const baseUrl = String(settings.account?.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new HttpError(500, '未配置账号服务地址', 'not_configured');

    let res;
    try {
      res = await fetch(baseUrl + '/account/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      throw new HttpError(502, '连不上账号服务：' + err.message, 'network');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new HttpError(res.status, (data && data.error && data.error.message) || '登录失败', (data && data.error && data.error.code) || 'login_failed');
    }
    if (!data || !data.token) throw new HttpError(502, '账号服务没有返回令牌', 'bad_response');

    updateSettings({
      ai: { provider: 'account' },
      account: { token: data.token, plan: data.plan || '', activatedAt: new Date().toISOString() },
    });
    return { ready: true, email, balance: data.balance || 0, plan: data.plan || '', status: data.status || 'active' };
  });

  // 账号服务是否已开通：域名没解析时，页面不该显示可用的注册表单。
  // 结果缓存 5 分钟，避免每次开设置页都去探测。
  let accountProbe = { at: 0, ok: false, reason: '' };
  r.get('/api/v1/account/service', async () => {
    if (Date.now() - accountProbe.at < 5 * 60_000) return accountProbe;

    const settings = getSettings();
    const baseUrl = String(settings.account?.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) {
      accountProbe = { at: Date.now(), ok: false, reason: '未配置账号服务地址' };
      return accountProbe;
    }
    try {
      const res = await fetch(baseUrl + '/terms', { signal: AbortSignal.timeout(6000) });
      accountProbe = res.ok
        ? { at: Date.now(), ok: true, reason: '' }
        : { at: Date.now(), ok: false, reason: '账号服务返回 ' + res.status };
    } catch {
      accountProbe = { at: Date.now(), ok: false, reason: '账号服务暂未开放' };
    }
    return accountProbe;
  });

  r.get('/api/v1/account/me', async () => {
    const cfg = resolveAiConfig();
    if (cfg.provider !== 'account' || !cfg.apiKey) return { ready: false, reason: '未激活' };
    try {
      const res = await fetch(cfg.baseUrl + '/account/me', {
        headers: { Authorization: 'Bearer ' + cfg.apiKey },
        signal: AbortSignal.timeout(10000),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) return { ready: false, reason: (d && d.error && d.error.message) || 'HTTP ' + res.status };
      return Object.assign({ ready: true }, d);
    } catch (err) {
      return { ready: false, reason: '连不上账号服务：' + err.message };
    }
  });

  // 退出账号：清 token，回到离线模式
  r.post('/api/v1/account/logout', () => {
    updateSettings({ ai: { provider: 'mock' }, account: { token: null, plan: '', activatedAt: '' } });
    return { ok: true };
  });

  // 应用内更新：只查不装。
  r.get('/api/v1/update/check', () => checkUpdate(meta.version || '0'));

  // 整库备份：桌面版的数据目录藏在系统目录里，用户找不到，必须能一键导出。
  r.get('/api/v1/backup', async () => {
    const pack = buildBackupZip(meta.version || '');
    return rawResponse(pack.zip, 'application/zip', {
      'Content-Disposition': `attachment; filename="backup.zip"; filename*=UTF-8''${encodeURIComponent(pack.name)}`,
      'Cache-Control': 'no-store',
      'X-Backup-Files': String(pack.files),
      'X-Backup-Uploads': String(pack.uploads),
    });
  });
  r.post('/api/v1/agent/run', async (ctx) => {
    const body = await readJson(ctx.req, config.jsonLimit);
    const projectId = body.project_id ? intParam(body.project_id) : null;
    if (projectId) ensureProject(projectId);
    return runAgent({
      projectId,
      question: body.question,
      history: Array.isArray(body.history) ? body.history.slice(-10) : [],
    });
  });

  return r;
}