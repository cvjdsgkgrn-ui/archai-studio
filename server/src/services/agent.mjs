// Agent：把「模型判断」和「确定性工具」分开。
//
// 一条铁律：模型只负责决定「调哪个工具、给什么参数」，以及把工具结果讲成人话。
// 几何、面积、层高、SVG、OBJ 全部由 services/ 里的确定性函数算，模型不产生任何数字。
//
// 循环：模型给出 tool_calls → 服务端执行 → 结果回灌 → 再问一次，最多 6 轮。
import { generate, resolveAiConfig, aiStatus } from '../ai.mjs';
import { getProject, projectOverview, listProjects } from './projects.mjs';
import { createZoning, listZonings, getZoning } from './zoning.mjs';
import { createMassing, getMassing, massingExports, siteOfMassing, updateMassing, gfaOf } from './massing.mjs';
import { dxfSummary } from './dxf.mjs';
import { ifcSummary } from './ifc.mjs';
import { buildProperties } from './properties.mjs';
import { appendEntry } from './chain.mjs';
import { skillBrief, readReference, skillInfo } from './skill.mjs';
import { HttpError } from '../http.mjs';

// ── 工具表 ───────────────────────────────────────────────────────────────────
// 每个工具：name / description / parameters / run(args)。
// description 写给模型看：说清「什么时候该用它」，不是复述参数名。

export const TOOLS = [
  {
    name: 'list_projects',
    description: '列出本机所有项目（id、名字、有没有任务书）。用户问「我有哪些项目」或需要确定 projectId 时先用它。',
    parameters: { type: 'object', properties: {}, required: [] },
    run: () => listProjects().map((p) => ({
      id: p.id, name: p.name, hasBrief: Boolean(p.brief && p.brief.trim()), updatedAt: p.updated_at,
    })),
  },
  {
    name: 'get_project',
    description: '读一个项目的任务书全文、基地条件与各阶段产出数量。动任何手之前先读它。',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer', description: '项目 id' } },
      required: ['projectId'],
    },
    run: ({ projectId }) => {
      const project = getProject(projectId);
      const overview = projectOverview(projectId);
      return {
        id: project.id,
        name: project.name,
        brief: project.brief,
        site: project.site,
        counts: overview.counts,
      };
    },
  },
  {
    name: 'plan_zoning',
    description: '按任务书与基地生成功能分区（确定性规则，不调模型）。会写库，返回分区 id、面积与分区清单。用户要「排一下功能分区」时用它。',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' }, name: { type: 'string', description: '分区名，可留空' } },
      required: ['projectId'],
    },
    run: async ({ projectId, name = '' }) => {
      const project = getProject(projectId);
      const zoning = await createZoning(projectId, {
        site: project.site, brief: project.brief, siteData: project.site_data || {}, useAI: false, name,
      });
      const zones = zoning.zones || [];
      return {
        zoningId: zoning.id,
        site: { w: zoning.site_w, d: zoning.site_d, area: zoning.site_area },
        zones: zones.map((z) => ({ id: z.id, label: z.label, kind: z.kind, floors: z.floors, area: z.area })),
        totalVolumeArea: zones.filter((z) => z.kind === 'volume').reduce((s, z) => s + (z.area || 0), 0),
      };
    },
  },
  {
    name: 'build_massing',
    description: '把某个分区抬成米制体块（层数/层高确定性推导），返回每个体块的宽深、层数、总高与底标高。用户要「出体块」时用它。',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        zoningId: { type: 'integer', description: '不传就用该项目最新的分区' },
      },
      required: ['projectId'],
    },
    run: async ({ projectId, zoningId = null }) => {
      const massing = await createMassing(projectId, { zoningId, useAI: false });
      return {
        massingId: massing.id,
        site: siteOfMassing(massing),
        blocks: massing.blocks.map((b) => ({
          id: b.id, label: b.label, mW: b.mW, mD: b.mD, layers: b.layers,
          heights: b.heights, mH: b.mH, baseElev: b.baseElev,
        })),
      };
    },
  },
  {
    name: 'inspect_exports',
    description: '列出某个体块能导出什么（OBJ / DXF / IFC / 轴测 / 剖面 / 属性集），带文件大小与构件清单。要说「能导出什么」或核对尺寸时用它，不要凭印象报格式。',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' }, massingId: { type: 'integer' } },
      required: ['projectId', 'massingId'],
    },
    run: ({ projectId, massingId }) => {
      const massing = getMassing(massingId);
      if (!massing) throw new HttpError(404, '体块不存在');
      const out = massingExports(massing);
      const site = siteOfMassing(massing);
      const props = buildProperties({
        blocks: massing.blocks, levels: massing.levels || [], site,
        projectName: getProject(projectId)?.name || '',
      });
      const dxf = dxfSummary(massing, site);
      const ifc = ifcSummary(massing);
      return {
        // 每个格式带一句「给谁用」，模型才不会把 DXF 说成给 Revit 的
        formats: [
          { format: 'OBJ', unit: '米', use: 'SketchUp / Rhino / Blender', blocks: out.obj.length > 0 ? (massing.blocks || []).length : 0 },
          { format: 'DXF', unit: '毫米', use: 'AutoCAD / 中望 / 浩辰', faces: dxf.faces, layers: ['ARCHAI-MASS', 'ARCHAI-SLAB', 'ARCHAI-SITE'] },
          { format: 'IFC4', unit: '米', use: 'Revit / ArchiCAD / BricsCAD', slabs: ifc.slabs, storeys: ifc.storeys, hasPset: true },
        ],
        elevationRange: { min: dxf.minZ, max: dxf.maxZ },
        distribution: out.rules.summary,
        components: props.components.slice(0, 40).map((c) => ({
          id: c.componentId, type: c.type,
          w: c.instanceParams.w, d: c.instanceParams.d, floors: c.instanceParams.floors,
        })),
      };
    },
  },
  {
    name: 'set_block_geometry',
    description: '改一个体块的层数、层高、基准标高或占地尺寸，会写库并重算。用户说「剧场改成三层」「这块抬到 4.5 米」这类调整时用它。改完必须读回返回值核对。',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        massingId: { type: 'integer' },
        blockLabel: { type: 'string', description: '体块名，如「剧场」。要先用 inspect 或读体块拿到准确名字' },
        layers: { type: 'integer', description: '层数 1–40，不传则不改' },
        floorH: { type: 'number', description: '单值层高（米），不传则不改' },
        baseElev: { type: 'number', description: '相对 ±0.000 的基准标高（米），地下给负值' },
      },
      required: ['projectId', 'massingId', 'blockLabel'],
    },
    run: ({ projectId, massingId, blockLabel, layers, floorH, baseElev }) => {
      const massing = getMassing(massingId);
      if (!massing) throw new HttpError(404, '体块不存在');
      const blocks = massing.blocks || [];
      const idx = blocks.findIndex((b) => (b.label || '').trim() === String(blockLabel).trim());
      if (idx < 0) {
        throw new HttpError(404, '没有叫「' + blockLabel + '」的体块。现有的：' + blocks.map((b) => b.label).join('、'));
      }
      const next = blocks.map((b, i) => {
        if (i !== idx) return b;
        const patch = {};
        if (layers !== undefined && layers !== null) patch.layers = Math.max(1, Math.min(40, Math.round(Number(layers))));
        if (floorH !== undefined && floorH !== null) patch.floorH = Math.max(2.2, Math.min(8, Number(floorH)));
        if (baseElev !== undefined && baseElev !== null) patch.baseElev = Math.max(-60, Math.min(60, Number(baseElev)));
        // 改了层数就按新层高重排逐层高度，否则退台会沿用旧数组
        if (patch.layers !== undefined || patch.floorH !== undefined) {
          const h = patch.floorH !== undefined ? patch.floorH : (b.floorH || 3.6);
          const n = patch.layers !== undefined ? patch.layers : (b.layers || 1);
          patch.heights = Array.from({ length: n }, () => h);
        }
        return { ...b, ...patch };
      });
      const updated = updateMassing(massingId, { blocks: next });
      const b = (updated.blocks || [])[idx];
      // GFA 用 massing.mjs 的官方口径，别在这里另算一套
      const gfa = gfaOf(b);
      const totalGfa = (updated.blocks || []).reduce((s, x) => s + gfaOf(x).actual, 0);
      return {
        block: b.label,
        layers: b.layers,
        floorH: b.floorH,
        heights: b.heights,
        totalHeight: Number((b.heights || []).reduce((s, h) => s + h, 0).toFixed(2)),
        baseElev: b.baseElev,
        size: b.mW + '×' + b.mD,
        gfaThisBlock: gfa.actual,
        gfaAllBlocks: Number(totalGfa.toFixed(2)),
      };
    },
  },
  {
    name: 'list_zonings',
    description: '列出项目已有的分区方案（id、面积、分区数、版本）。要在多个方案间比较时用它。',
    parameters: { type: 'object', properties: { projectId: { type: 'integer' } }, required: ['projectId'] },
    run: ({ projectId }) => listZonings(projectId).map((z) => ({
      id: z.id, name: z.name, revision: z.revision, zoneCount: (z.zones || []).length,
      siteArea: z.site_area, created: z.created_at,
    })),
  },
  {
    name: 'read_zoning',
    description: '读一个分区的全部细节（每个分区的坐标、面积、层数、说明）。要算指标或核对面积时用它，不要凭印象。',
    parameters: { type: 'object', properties: { zoningId: { type: 'integer' } }, required: ['zoningId'] },
    run: ({ zoningId }) => {
      const zoning = getZoning(zoningId);
      if (!zoning) throw new HttpError(404, '分区不存在');
      return {
        id: zoning.id, name: zoning.name, analysis: zoning.analysis,
        site: { w: zoning.site_w, d: zoning.site_d, area: zoning.site_area },
        zones: zoning.zones,
      };
    },
  },
  {
    name: 'read_reference',
    description: '读建筑前期设计方法里的某一篇参考（契约、判断标准、边界）。用户问到「证据怎么标」「选项怎么比」「场地怎么记」这类方法论问题时用它。',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', description: '文件名，如 concept-options-and-decisions.md' } },
      required: ['name'],
    },
    run: ({ name }) => ({ name, content: readReference(name).slice(0, 8000) }),
  },
  {
    name: 'list_references',
    description: '列出可读的方法参考文件。不确定该读哪篇时先看这个清单。',
    parameters: { type: 'object', properties: {}, required: [] },
    run: () => skillInfo().references || [],
  },
  {
    name: 'note_to_chain',
    description: '把结论写进项目思维链，留一条可追溯记录。做完一件有实质结果的事之后调一次，不要每句话都记。',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        title: { type: 'string', description: '一句话结论' },
        body: { type: 'string', description: '依据与取舍' },
      },
      required: ['projectId', 'title'],
    },
    run: ({ projectId, title, body = '' }) => {
      const entry = appendEntry(projectId, { kind: 'note', title, body, refType: 'agent' });
      return { entryId: entry.id, seq: entry.seq };
    },
  },
];

const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

// 给前端/接口看的工具清单（不带实现）。
export function toolSpecs() {
  return TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters }));
}

// ── 提示词 ───────────────────────────────────────────────────────────────────

const SYSTEM = [
  '你在一台本机的建筑设计工作台里，代替设计师操作工具。',
  '',
  '规则：',
  '1. 任何数字都来自工具返回值。不要自己算面积、层高、GFA，不要估算——工具不给你就说不给。',
  '2. 一次只调一个工具，看结果再决定下一步。',
  '3. 需要 projectId 而用户没给时，先调 list_projects。有多个项目就列出来问，别猜。',
  '4. 工具报错就把错误原文说出来，不要换个参数硬试第二遍。',
  '5. 说结论时说清依据来自哪一步工具结果；没做的部分明说没做。',
  '6. 用简体中文，短句，不写客套。',
  '7. 涉及「证据怎么标、方案怎么比、场地怎么记」这类方法问题时，先调 list_references 再 read_reference，别凭印象答。',
].join('\n');

function toolPrompt() {
  const lines = ['可用工具（一次调一个）：'];
  for (const t of TOOLS) {
    lines.push('- ' + t.name + '：' + t.description);
    const props = t.parameters.properties || {};
    const keys = Object.keys(props);
    if (keys.length) lines.push('  参数：' + keys.map((k) => k + '(' + props[k].type + ')').join(', '));
  }
  return lines.join('\n');
}

const CALL_FORMAT = [
  '要调用工具时，只输出一行 JSON，不要别的字：',
  '{"tool":"工具名","args":{...}}',
  '',
  '不需要工具、或已有足够信息回答时，直接输出中文答复，不要输出 JSON。',
].join('\n');

// ── 解析模型输出 ─────────────────────────────────────────────────────────────
// 模型可能包围栏、可能前后加话。只认「能解析成带 tool 的对象」这一种。
function parseToolCall(text) {
  const raw = String(text || '').trim();
  const candidates = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) candidates.push(fenced[1].trim());
  const braced = raw.match(/\{[\s\S]*\}/);
  if (braced) candidates.push(braced[0]);
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && typeof parsed.tool === 'string' && TOOL_BY_NAME.has(parsed.tool)) {
        return { tool: parsed.tool, args: parsed.args && typeof parsed.args === 'object' ? parsed.args : {} };
      }
    } catch { /* 试下一个候选 */ }
  }
  return null;
}

// 工具结果的一句话摘要：只挑能判断「这步成没成」的数，不做全量展开。
export function summarizeStep(step) {
  const r = step.result;
  if (!step.ok) return String((r && r.error) || '失败');
  if (!r || typeof r !== 'object') return String(r).slice(0, 120);
  if (Array.isArray(r)) return r.length + ' 条';
  if ('zoningId' in r) return '分区 ' + r.zoningId + '，' + (r.zones || []).length + ' 个，' + ((r.site && r.site.area) || '?') + ' ㎡';
  if ('massingId' in r) return '体块 ' + r.massingId + '，' + (r.blocks || []).length + ' 块';
  if ('components' in r) return (r.components || []).length + ' 个构件';
  if ('id' in r && 'name' in r) return r.name;
  if ('entryId' in r) return '第 ' + r.seq + ' 条';
  return Object.keys(r).slice(0, 4).join('、');
}

// 测试接缝：解析与摘要单独可测，不必起服务或连模型。
export const parseToolCallForTest = parseToolCall;
export const summarizeForTest = summarizeStep;

// ── 主循环 ───────────────────────────────────────────────────────────────────
// 返回 { reply, steps[], rounds, offline }。steps 是给前端画的执行轨迹。

export async function runAgent({ projectId = null, question, history = [], maxRounds = 6 } = {}) {
  const ask = String(question || '').trim();
  if (!ask) throw new HttpError(400, '问题不能为空');

  const status = aiStatus();
  const steps = [];

  let context = '';
  if (projectId) {
    const project = getProject(projectId);
    if (project) {
      context = [
        '当前项目：' + project.name + '（id ' + project.id + '）',
        project.brief ? '任务书：' + String(project.brief).slice(0, 800) : '任务书：空',
        project.site ? '基地：' + project.site : '',
      ].filter(Boolean).join('\n');
    }
  }
  if (history.length) {
    const recent = history.slice(-6).map((m) => (m.role === 'user' ? '用户：' : '助手：') + String(m.content || '').slice(0, 300));
    context += (context ? '\n\n' : '') + '最近对话：\n' + recent.join('\n');
  }

  const brief = skillBrief();
  let transcript = [context, brief, toolPrompt(), CALL_FORMAT, '用户：' + ask].filter(Boolean).join('\n\n');

  let rounds = 0;
  let reply = '';

  while (rounds < maxRounds) {
    rounds += 1;
    const raw = await generate({ prompt: transcript, system: SYSTEM, task: 'agent' });
    const call = parseToolCall(raw);

    if (!call) {
      reply = String(raw || '').trim();
      break;
    }

    const tool = TOOL_BY_NAME.get(call.tool);
    let result;
    let failed = false;
    try {
      result = await tool.run(call.args);
    } catch (err) {
      failed = true;
      result = { error: err.message || String(err) };
    }

    steps.push({ round: rounds, tool: call.tool, args: call.args, ok: !failed, result });
    // 结果回灌：只给数据，不加评价词，避免模型顺着夸。
    transcript += [
      '',
      '已调用 ' + call.tool + '：',
      '```json',
      JSON.stringify(result, null, 1).slice(0, 6000),
      '```',
      failed ? '（这一步失败，把错误如实告诉用户，不要重试同一调用。）' : '继续下一步，或直接回答。',
    ].join('\n');
  }

  if (!reply) {
    const final = await generate({
      prompt: transcript + '\n\n轮次用尽。基于上面的工具结果给出最终答复，不要再调用工具。',
      system: SYSTEM,
      task: 'agent',
    });
    reply = String(final || '').trim();
  }

  return {
    reply,
    steps,
    rounds,
    offline: status.provider === 'mock' || !status.ready,
    model: resolveAiConfig().model,
  };
}