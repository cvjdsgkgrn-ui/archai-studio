// 体块红线与退线实时几何校验：纯函数，供 3D 视口高亮、检查器状态与单测共用。
import {
  buildableRect,
  footprintOf,
  normalizeSetbacks,
  parseSetbacksFromText,
  pointInSite,
  type BuildableRect,
  type Setbacks,
} from '@archai/core';
import { normalizeRotDeg } from './massing-form.js';
import type { MassingBlock } from './types.js';

type ViolationSide = 'north' | 'south' | 'east' | 'west';

export interface BlockCompliance {
  blockId: string;
  status: 'ok' | 'setback' | 'redline';
  outsideRedline: boolean;
  outsideSetback: boolean;
  groundFloorViolation: boolean;
  violatedSides: ViolationSide[];
  overrunBySide: Partial<Record<ViolationSide, number>>;
  maxOverrunMeters: number;
  hasFormSetback: boolean;
}

export interface MassingComplianceSummary {
  byId: Record<string, BlockCompliance>;
  redlineCount: number;
  setbackCount: number;
  setbacks: Setbacks | null;
  buildableRect: BuildableRect | null;
}

const EPS = 0.01;
const SIDE_LABEL: Record<ViolationSide, string> = {
  north: '北侧',
  south: '南侧',
  east: '东侧',
  west: '西侧',
};

function hasPositiveSetback(s: Setbacks | null): s is Setbacks {
  return Boolean(s && !s.invalid && (s.north > 0 || s.south > 0 || s.east > 0 || s.west > 0));
}

/** 从项目 site_data 或场地/任务书文本解析有效退线；全 0 或无效时返回 null。 */
export function resolveMassingSetbacks(
  project: { site?: string | null; brief?: string | null; site_data?: Record<string, unknown> } | null | undefined,
  siteW: number,
  siteD: number,
): Setbacks | null {
  if (!project) return null;
  const rawFromData = project.site_data?.setbacks ?? project.site_data?.setback;
  const fromData = normalizeSetbacks(rawFromData, { width: siteW, depth: siteD });
  if (hasPositiveSetback(fromData)) return fromData;

  const text = `${project.site ?? ''}\n${project.brief ?? ''}`;
  const fromText = parseSetbacksFromText(text);
  const normalized = fromText ? normalizeSetbacks(fromText, { width: siteW, depth: siteD }) : null;
  return hasPositiveSetback(normalized) ? normalized : null;
}

/** 计算单个体块某层在世界平面（米制 X/Y）上的外轮廓角点（含旋转与逐层退台）。 */
function layerWorldPoints(block: MassingBlock, layerIndex: number): { x: number; y: number }[] {
  const fp = footprintOf(block, layerIndex);
  const rawPts =
    fp.polygon && fp.polygon.length >= 3
      ? fp.polygon
      : [
          { x: fp.ox, y: fp.oy },
          { x: fp.ox + fp.w, y: fp.oy },
          { x: fp.ox + fp.w, y: fp.oy + fp.d },
          { x: fp.ox, y: fp.oy + fp.d },
        ];
  const rotDeg = normalizeRotDeg(block.rotDeg);
  if (Math.abs(rotDeg) < 0.01) return rawPts;

  const cx = block.ox + block.mW / 2;
  const cy = block.oy + block.mD / 2;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return rawPts.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: cx + dx * cos + dy * sin, y: cy - dx * sin + dy * cos };
  });
}

function roundOverrun(v: number): number {
  return Math.round(Math.max(0, v) * 100) / 100;
}

/** 评估单个体块是否越红线、超退线以及是否带退台收进。 */
export function evaluateBlockCompliance(
  block: MassingBlock,
  ctx: {
    siteW: number;
    siteD: number;
    siteBoundary?: { x: number; y: number }[];
    siteHoles?: { x: number; y: number }[][];
    buildableRect?: BuildableRect | null;
  },
): BlockCompliance {
  const layers = Math.max(1, block.layers || 1);
  const hasPolygonSite = Boolean(ctx.siteBoundary && ctx.siteBoundary.length >= 3);
  const holes = ctx.siteHoles ?? [];
  const rect = ctx.buildableRect ?? null;

  let outsideRedline = false;
  let outsideSetback = false;
  let groundFloorViolation = false;
  let maxRedlineOverrun = 0;
  let maxSetbackOverrun = 0;
  const sides = new Set<ViolationSide>();
  const overrunBySide: Partial<Record<ViolationSide, number>> = {};
  const recordSide = (side: ViolationSide, val: number) => {
    if (val <= EPS) return;
    sides.add(side);
    const rounded = roundOverrun(val);
    if (rounded > (overrunBySide[side] ?? 0)) overrunBySide[side] = rounded;
  };

  for (let i = 0; i < layers; i += 1) {
    const pts = layerWorldPoints(block, i);
    for (const p of pts) {
      const overBoxW = -p.x;
      const overBoxE = p.x - ctx.siteW;
      const overBoxN = -p.y;
      const overBoxS = p.y - ctx.siteD;
      // 1) 场地红线检查（优先使用多边形场地含内洞，否则按矩形基地 [0, siteW]×[0, siteD]）
      if (hasPolygonSite) {
        if (!pointInSite(p, ctx.siteBoundary!, holes)) {
          outsideRedline = true;
          if (i === 0) groundFloorViolation = true;
          const boxOver = Math.max(0, overBoxW, overBoxE, overBoxN, overBoxS);
          if (boxOver > maxRedlineOverrun) maxRedlineOverrun = boxOver;
          recordSide('north', overBoxN);
          recordSide('south', overBoxS);
          recordSide('east', overBoxE);
          recordSide('west', overBoxW);
        }
      } else {
        const over = Math.max(overBoxW, overBoxE, overBoxN, overBoxS);
        if (over > EPS) {
          outsideRedline = true;
          if (i === 0) groundFloorViolation = true;
          if (over > maxRedlineOverrun) maxRedlineOverrun = over;
          recordSide('north', overBoxN);
          recordSide('south', overBoxS);
          recordSide('east', overBoxE);
          recordSide('west', overBoxW);
        }
      }

      // 2) 退线可建区检查
      if (rect && rect.w > 0 && rect.d > 0) {
        const overW = rect.x - p.x;
        const overE = p.x - (rect.x + rect.w);
        const overN = rect.y - p.y;
        const overS = p.y - (rect.y + rect.d);
        const over = Math.max(overW, overE, overN, overS);
        if (over > EPS) {
          outsideSetback = true;
          if (i === 0) groundFloorViolation = true;
          if (over > maxSetbackOverrun) maxSetbackOverrun = over;
          recordSide('north', overN);
          recordSide('south', overS);
          recordSide('east', overE);
          recordSide('west', overW);
        }
      }
    }
  }

  const hasFormSetback =
    Array.isArray(block.insets) &&
    block.insets.some((row) => row.n > 0 || row.s > 0 || row.e > 0 || row.w > 0);

  const status: BlockCompliance['status'] = outsideRedline
    ? 'redline'
    : outsideSetback
      ? 'setback'
      : 'ok';

  return {
    blockId: block.id,
    status,
    outsideRedline,
    outsideSetback,
    groundFloorViolation,
    violatedSides: [...sides],
    overrunBySide,
    maxOverrunMeters: roundOverrun(outsideRedline ? Math.max(maxRedlineOverrun, maxSetbackOverrun) : maxSetbackOverrun),
    hasFormSetback,
  };
}

/** 批量评估整个体块方案的红线与退线实时合规状态。 */
export function evaluateMassingCompliance(
  blocks: MassingBlock[],
  ctx: {
    siteW: number;
    siteD: number;
    siteBoundary?: { x: number; y: number }[];
    siteHoles?: { x: number; y: number }[][];
    setbacks?: Setbacks | null;
  },
): MassingComplianceSummary {
  const setbacks = hasPositiveSetback(ctx.setbacks ?? null) ? ctx.setbacks! : null;
  const rect = setbacks ? buildableRect({ width: ctx.siteW, depth: ctx.siteD }, setbacks) : null;

  const byId: Record<string, BlockCompliance> = {};
  let redlineCount = 0;
  let setbackCount = 0;

  for (const b of blocks) {
    const res = evaluateBlockCompliance(b, {
      siteW: ctx.siteW,
      siteD: ctx.siteD,
      siteBoundary: ctx.siteBoundary,
      siteHoles: ctx.siteHoles,
      buildableRect: rect,
    });
    byId[b.id] = res;
    if (res.status === 'redline') redlineCount += 1;
    else if (res.status === 'setback') setbackCount += 1;
  }

  return {
    byId,
    redlineCount,
    setbackCount,
    setbacks,
    buildableRect: rect,
  };
}

/** 格式化单块越界原因，供 3D HUD 与检查器共用。 */
export function formatComplianceBadge(c: BlockCompliance | undefined): string | null {
  if (!c || c.status === 'ok') return null;
  const sideText = c.violatedSides.length
    ? `${c.violatedSides.map((s) => SIDE_LABEL[s]).join('/')}`
    : '';
  const overrunText = c.maxOverrunMeters > 0 ? ` ${c.maxOverrunMeters} m` : '';
  if (c.status === 'redline') {
    return `超出场地红线${sideText ? `（${sideText}${overrunText}）` : overrunText ? `（${overrunText.trim()}）` : ''}`;
  }
  return `超出${sideText || '退线'}退线${overrunText}`;
}

const SIDE_ORDER: ViolationSide[] = ['north', 'south', 'east', 'west'];

function ceilSetbackMeters(v: number): number {
  return Math.max(0.5, Math.min(15, Math.ceil(v * 10) / 10));
}

/** 根据实时越界方向与超距，生成一键唤起 Agent 自动平移/退台纠偏的指令。 */
export function buildComplianceFixPrompt(
  block: Pick<MassingBlock, 'id' | 'label'>,
  compliance: BlockCompliance | undefined,
  massingId: number,
): string | null {
  if (!compliance || compliance.status === 'ok') return null;
  const parts = SIDE_ORDER.filter((s) => (compliance.overrunBySide[s] ?? 0) > EPS).map(
    (s) => `${SIDE_LABEL[s]}退台 ${ceilSetbackMeters(compliance.overrunBySide[s]!)}m`,
  );
  const setbackText = parts.length
    ? parts.join('、')
    : `统一退台 ${ceilSetbackMeters(compliance.maxOverrunMeters || 1.5)}m`;
  if (compliance.groundFloorViolation) {
    return `对体块「${block.label}」（id=${block.id}，massingId=${massingId}）执行首层纠偏：平移收进可建区，并结合超距做${setbackText}，然后重新核验红线退线合规`;
  }
  return `对体块「${block.label}」（id=${block.id}，massingId=${massingId}）按超距自动退台纠偏：${setbackText}，并重新核验红线退线合规`;
}
