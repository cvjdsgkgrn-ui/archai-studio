import { describe, expect, it } from 'vitest';
import {
  STAGES,
  ZONE_KINDS,
  CHAIN_KINDS,
  ASSET_KINDS,
  STYLE_DIMS,
  DEBATE_DIMENSIONS,
  SiteDataSchema,
  CreateProjectSchema,
  UpdateProjectSchema,
  ZoneSchema,
  CreateZoningSchema,
  BlockSchema,
  CreateMassingSchema,
  UpdateMassingSchema,
  CreateCaseSchema,
  CreateDebateSchema,
  CreateAssetSchema,
  CreateMemoSchema,
  CAPABILITY_TIERS,
  computeStageDone,
  parseJsonColumn,
  round,
  clamp,
} from '@archai/core';

describe('P1 · schema 收敛（对照旧实现口径）', () => {
  it('阶段定义与旧 stages.mjs 完全一致（key/index/label）', () => {
    expect(STAGES.map((s) => [s.key, s.index, s.label])).toEqual([
      ['site', 1, '场地'],
      ['brief', 2, '任务书'],
      ['cases', 3, '案例'],
      ['debate', 4, '辩论'],
      ['zoning', 5, '分区'],
      ['massing', 6, '体块'],
      ['style', 7, '风格'],
      ['chain', 8, '思维链'],
      ['assets', 9, '素材'],
      ['deepen', 10, '深化'],
    ]);
  });

  it('五个分区类型与旧的 ZONE_KINDS 一致', () => {
    expect(ZONE_KINDS.map((z) => z.key)).toEqual([
      'volume', 'support', 'plaza', 'landscape', 'circulation',
    ]);
  });

  it('思维链 8 种、素材 5 种、风格 6 维、辩论 4 维 —— 数量与旧实现一致', () => {
    expect(CHAIN_KINDS).toHaveLength(8);
    expect(ASSET_KINDS).toHaveLength(5);
    expect(STYLE_DIMS).toHaveLength(6);
    expect(DEBATE_DIMENSIONS).toHaveLength(4);
  });
});

describe('P1 · 项目校验（旧 projects.mjs 的 400 都在这里）', () => {
  it('名称超 80 字拒绝，空白拒绝', () => {
    expect(CreateProjectSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
    expect(CreateProjectSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(CreateProjectSchema.safeParse({ name: '街角小剧场' }).success).toBe(true);
  });

  it('brief/site 缺省为空串，超 20000 字拒绝', () => {
    const ok = CreateProjectSchema.parse({ name: 'a' });
    expect(ok.brief).toBe('');
    expect(ok.site).toBe('');
    expect(UpdateProjectSchema.safeParse({ brief: 'x'.repeat(20001) }).success).toBe(false);
  });

  it('site_data 必须是对象，不是数组/字符串', () => {
    expect(SiteDataSchema.safeParse([]).success).toBe(false);
    expect(SiteDataSchema.safeParse('80x60').success).toBe(false);
    expect(SiteDataSchema.safeParse({ width: 80, depth: 60, street: 'south' }).success).toBe(true);
    expect(SiteDataSchema.safeParse({ street: 'northwest' }).success).toBe(false);
  });
});

describe('P1 · 分区几何（旧 zoning.mjs 的夹紧规则）', () => {
  it('坐标超出 0–100 直接拒绝（旧代码是 clamp，schema 层先拦住脏值）', () => {
    const base = { id: 'z1', label: '观众厅', kind: 'volume', x: 0, y: 0, w: 40, h: 30 };
    expect(ZoneSchema.safeParse(base).success).toBe(true);
    expect(ZoneSchema.safeParse({ ...base, x: 101 }).success).toBe(false);
    expect(ZoneSchema.safeParse({ ...base, w: -1 }).success).toBe(false);
  });

  it('分区类型只认五个枚举值', () => {
    const base = { id: 'z1', label: 'x', x: 0, y: 0, w: 10, h: 10 };
    expect(ZoneSchema.safeParse({ ...base, kind: 'volume' }).success).toBe(true);
    expect(ZoneSchema.safeParse({ ...base, kind: 'roof' }).success).toBe(false);
  });

  it('层数上限 30、负层数拒绝（旧 clamp 0..30）', () => {
    const base = { id: 'z1', label: 'x', kind: 'volume', x: 0, y: 0, w: 10, h: 10 };
    expect(ZoneSchema.safeParse({ ...base, floors: 30 }).success).toBe(true);
    expect(ZoneSchema.safeParse({ ...base, floors: 31 }).success).toBe(false);
    expect(ZoneSchema.safeParse({ ...base, floors: -1 }).success).toBe(false);
  });

  it('createZoning 的 useAI 默认 false', () => {
    expect(CreateZoningSchema.parse({}).useAI).toBe(false);
  });
});

describe('P1 · 体块（旧 massing.mjs 的夹紧区间）', () => {
  const block = {
    id: 'b1', zone_id: 'z1', label: '观众厅', kind: 'volume' as const,
    mW: 33.5, mD: 18.5, ox: 0, oy: 0,
    layers: 2, floorH: 3.6, heights: [3.6, 3.6], mH: 7.2,
  };

  it('合法体块通过，heights 与 layers 长度对齐', () => {
    const parsed = BlockSchema.parse(block);
    expect(parsed.heights).toHaveLength(parsed.layers);
  });

  it('层高超 8 m、层数超 40、占地小于 2 m 都拒绝（旧 clamp 的边界）', () => {
    expect(BlockSchema.safeParse({ ...block, floorH: 8.1 }).success).toBe(false);
    expect(BlockSchema.safeParse({ ...block, layers: 41, heights: Array(41).fill(3.6) }).success).toBe(false);
    expect(BlockSchema.safeParse({ ...block, mW: 1.5 }).success).toBe(false);
  });

  it('基准标高限制 ±60 m（地下给负值）', () => {
    expect(BlockSchema.safeParse({ ...block, baseElev: -12 }).success).toBe(true);
    expect(BlockSchema.safeParse({ ...block, baseElev: -61 }).success).toBe(false);
  });

  it('体块数组不能为空——空模型没意义（旧的 assertBlocksInput）', () => {
    expect(UpdateMassingSchema.safeParse({ blocks: [] }).success).toBe(false);
    expect(CreateMassingSchema.parse({}).zoningId).toBeNull();
  });
});

describe('P1 · 其余域的必填与上限', () => {
  it('案例标题必填、debate 方向必填', () => {
    expect(CreateCaseSchema.safeParse({}).success).toBe(false);
    expect(CreateCaseSchema.safeParse({ title: '蓬皮杜中心' }).success).toBe(true);
    expect(CreateDebateSchema.safeParse({ direction: '  ' }).success).toBe(false);
    expect(CreateDebateSchema.parse({ direction: '做一个下沉剧场' }).caseIds).toEqual([]);
  });

  it('素材类型不合法直接拒绝，不静默改成「参考资料」（旧 createAsset 的行为）', () => {
    expect(CreateAssetSchema.safeParse({ name: '总平面', kind: 'video' }).success).toBe(false);
    expect(CreateAssetSchema.parse({ name: '总平面' }).kind).toBe('image');
  });

  it('备忘单条不超 4000 字（旧 addMemo 的硬上限）', () => {
    expect(CreateMemoSchema.safeParse({ content: 'x'.repeat(4000) }).success).toBe(true);
    expect(CreateMemoSchema.safeParse({ content: 'x'.repeat(4001) }).success).toBe(false);
  });
});

describe('P1 · Agent 能力档位是封闭集合', () => {
  it('四档，没有第五档', () => {
    expect(CAPABILITY_TIERS).toEqual(['read', 'compute', 'write-data', 'forbidden']);
  });
});

describe('P1 · 公共工具函数与旧 util.mjs 同语义', () => {
  it('round 消浮点尾巴、clamp 两端都夹', () => {
    expect(round(0.1 + 0.2, 2)).toBe(0.3);
    expect(round(1.2345, 1)).toBe(1.2);
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });

  it('parseJsonColumn 对脏数据退兜底，不抛错（旧库里真有 NULL 与半截 JSON）', () => {
    expect(parseJsonColumn(null, [])).toEqual([]);
    expect(parseJsonColumn('', {})).toEqual({});
    expect(parseJsonColumn('{"a":1}', {})).toEqual({ a: 1 });
    expect(parseJsonColumn('{半截', [])).toEqual([]);
    expect(parseJsonColumn([1, 2], [])).toEqual([1, 2]);
  });

  it('阶段完成口径与旧 stageDone 一致', () => {
    const empty = computeStageDone({ brief: '' }, {
      sites_with_boundary: 0,
      cases: 0, images: 0, debates: 0, zonings: 0, massings: 0, styles: 0,
      assets: 0, attachments: 0, memos: 0, chain: 0,
      debates_resolved: 0, zonings_filled: 0, massings_filled: 0, styles_filled: 0,
    });
    expect(Object.values(empty).every((v) => v === false)).toBe(true);

    const full = computeStageDone({ brief: '任务书' }, {
      sites_with_boundary: 1,
      cases: 1, images: 2, debates: 1, zonings: 1, massings: 1, styles: 1,
      assets: 1, attachments: 0, memos: 0, chain: 3,
      debates_resolved: 1, zonings_filled: 1, massings_filled: 1, styles_filled: 1,
    });
    expect(Object.values(full).every((v) => v === true)).toBe(true);
  });
});