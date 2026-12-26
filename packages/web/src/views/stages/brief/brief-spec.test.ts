import { describe, expect, it } from 'vitest';
import {
  BRIEF_TEMPLATES,
  applyTemplateToSpec,
  computeBriefMetrics,
  createEmptyBriefSpec,
  detectBriefGaps,
  mergeSiteFeaturesToAdaptations,
  parseRequirementsText,
  summarizeSiteContinuity,
  syncChecklistFromSpec,
  synthesizeBriefText,
} from './brief-spec.js';

describe('brief-spec 多业态任务书引擎', () => {
  it('支持多业态模板叠加合并（去重同名空间并保留全部业态标签）', () => {
    const theater = BRIEF_TEMPLATES.find((t) => t.id === 'theater')!;
    const retail = BRIEF_TEMPLATES.find((t) => t.id === 'retail')!;
    const step1 = applyTemplateToSpec(createEmptyBriefSpec(), theater, 'replace');
    const step2 = applyTemplateToSpec(step1, retail, 'merge');

    expect(step2.formats).toContain('culture');
    expect(step2.formats).toContain('retail');
    expect(step2.rooms.length).toBeGreaterThan(step1.rooms.length);
  });

  it('能从粘贴的设计要求中解析带数量房间、单体面积房间与规划约束', () => {
    const raw =
      '拟将老厂房改造为城市更新复合空间，结合精品民宿与咖啡书店。总建筑面积 2600㎡，容积率 1.5，建筑密度 45%，限高 18m，地下 1 层。包含：景观客房 12间 每间38㎡、咖啡书店 220㎡、公共展厅 360㎡。';
    const parsed = parseRequirementsText(raw);

    expect(parsed.formats).toEqual(expect.arrayContaining(['renewal', 'hospitality', 'retail']));
    expect(parsed.constraints.targetGfa).toBe(2600);
    expect(parsed.constraints.maxFar).toBe(1.5);
    expect(parsed.constraints.maxCoverage).toBe(45);
    expect(parsed.constraints.maxHeight).toBe(18);
    expect(parsed.constraints.basementFloors).toBe(1);
    expect(parsed.rooms.find((r) => r.name.includes('客房'))).toMatchObject({
      count: 12,
      unitArea: 38,
    });
    expect(parsed.rooms.find((r) => r.name.includes('咖啡书店'))).toMatchObject({
      count: 1,
      unitArea: 220,
    });
  });

  it('仅输入一句话大概需求时，自动按识别业态生成可继续完善的初始房间草案', () => {
    const parsed = parseRequirementsText('我想做一个城市更新老厂房改造，加上书店咖啡和文创办公');
    expect(parsed.usedTemplateFallback).toBe(true);
    expect(parsed.formats).toEqual(expect.arrayContaining(['renewal', 'retail', 'office']));
    expect(parsed.rooms.length).toBeGreaterThan(5);
  });

  it('承接第 1 阶段场地保留物与可改造物，并合成下游可解析的任务书正文', () => {
    const adaptations = mergeSiteFeaturesToAdaptations([], [
      { id: 'f1', kind: 'preserved', name: '红砖烟囱', x: 10, y: 10, note: '工业地标' },
      { id: 'f2', kind: 'renovatable', name: '北侧老仓库', x: 20, y: 20, note: '砖混结构完好' },
      { id: 'f3', kind: 'viewpoint', name: '南向江景', x: 5, y: 5 },
    ]);
    expect(adaptations).toHaveLength(2);
    expect(adaptations[0]!.strategy).toBe('preserve_landmark');
    expect(adaptations[1]!.strategy).toBe('adaptive_reuse');

    const renewal = BRIEF_TEMPLATES.find((t) => t.id === 'renewal')!;
    const spec = {
      ...applyTemplateToSpec(createEmptyBriefSpec(), renewal, 'replace'),
      siteAdaptations: adaptations,
    };
    const text = synthesizeBriefText(spec, '滨江老厂房更新');
    expect(text).toContain('功能房间清单：');
    expect(text).toContain('旧建活化主展厅 480㎡');
    expect(text).toContain('保留物「红砖烟囱」');
    expect(text).toContain('可改造物「北侧老仓库」');
  });

  it('实时计算总建面、容积率、建筑密度并在超限时输出预警', () => {
    const hotel = BRIEF_TEMPLATES.find((t) => t.id === 'hotel')!;
    const spec = applyTemplateToSpec(createEmptyBriefSpec(), hotel, 'replace');
    const metrics = computeBriefMetrics(spec, 600, 400);

    expect(metrics.totalRoomsCount).toBe(19);
    expect(metrics.buildingGfa).toBeGreaterThan(0);
    expect(metrics.estimatedFar).not.toBeNull();
    expect(metrics.warnings.some((w) => w.includes('容积率') || w.includes('基底'))).toBe(true);
  });

  it('能将场地保留物、周边建筑与自然环境汇总成基地条件文本', () => {
    const summary = summarizeSiteContinuity({
      area: 2400,
      location: { lat: 31.2, lng: 121.4, zoom: 17, address: '上海西岸' },
      features: [
        { id: 'f1', kind: 'preserved', name: '百年古樟', x: 10, y: 10 },
        { id: 'f2', kind: 'renovatable', name: '红砖厂房', x: 20, y: 20 },
      ],
      contextBuildings: [
        { id: 'b1', name: '东侧住宅', polygon: [], height: 18, floors: 6 },
      ],
      environment: {
        summerWindDeg: 135,
        winterWindDeg: 315,
        noiseSide: 'south',
      },
    });
    expect(summary).toContain('上海西岸');
    expect(summary).toContain('百年古樟');
    expect(summary).toContain('红砖厂房');
    expect(summary).toContain('1 栋建筑');
    expect(summary).toContain('夏东南风');
  });

  it('支持细节描述、创新可选项、自动缺口检测与可打钩待办表去重同步', () => {
    const base = createEmptyBriefSpec();
    const gaps = detectBriefGaps(base, { hasStreet: false });
    expect(gaps.some((g) => g.includes('功能房间清单'))).toBe(true);
    expect(gaps.some((g) => g.includes('临街方向'))).toBe(true);

    const spec = {
      ...base,
      detailNotes: '首层沿街通透，保留老厂房钢桁架露明',
      supplements: ['确认地下车位配比'],
      desiredEffects: ['sky_walk', 'roof_garden'],
      customInnovations: ['入口做可投影红砖景墙'],
    };

    const text = synthesizeBriefText(spec, '更新项目');
    expect(text).toContain('期望效果与创新点：空中连廊 / 立体漫游、屋顶花园 / 退台社交、入口做可投影红砖景墙');
    expect(text).toContain('细节描述：首层沿街通透');
    expect(text).toContain('待补充确认：确认地下车位配比');

    const todos1 = syncChecklistFromSpec(spec, ['预估容积率 1.8 超出设定上限 1.5']);
    expect(todos1).toHaveLength(5);
    expect(todos1.some((t) => t.category === 'innovation' && t.title.includes('空中连廊'))).toBe(true);
    expect(todos1.some((t) => t.category === 'supplement' && t.title.includes('地下车位配比'))).toBe(true);
    expect(todos1.some((t) => t.category === 'warning' && t.title.includes('容积率'))).toBe(true);

    // 勾选第一条后再次同步，不重复追加且保留已完成勾选状态
    const marked = todos1.map((t, i) => (i === 0 ? { ...t, done: true } : t));
    const todos2 = syncChecklistFromSpec({ ...spec, checklist: marked }, [
      '预估容积率 1.8 超出设定上限 1.5',
    ]);
    expect(todos2).toHaveLength(5);
    expect(todos2[0]!.done).toBe(true);
  });
});
