import { describe, expect, it } from 'vitest';
import type { Case, Project } from '../../../lib/types.js';
import {
  buildCaseStrategySync,
  extractCaseKeywords,
  resolveCaseCoverSrc,
} from './case-workbench.js';

describe('case-workbench 纯逻辑', () => {
  it('能承接阶段 1 场地保留物与阶段 2 多业态任务书生成中英双语关键词', () => {
    const project: Project = {
      id: 1,
      name: '老厂房更新项目',
      brief: '',
      site: '',
      site_data: {
        siteFeatures: [
          { id: 'f1', kind: 'preserved', name: '红砖烟囱' },
          { id: 'f2', kind: 'focal', name: '东侧河景' },
        ],
        briefSpec: {
          formats: ['renewal', 'retail'],
          customInnovations: ['屋顶花园'],
          rooms: [],
          siteAdaptations: [{ featureId: 'f1', featureName: '红砖烟囱', strategy: '保留做广场地标' }],
        },
      },
      archived: 0,
      created_at: null,
      updated_at: null,
    };

    const kws = extractCaseKeywords(project);
    expect(kws.some((k) => k.zh.includes('更新') && k.en.includes('urban renewal'))).toBe(true);
    expect(kws.some((k) => k.zh.includes('红砖烟囱'))).toBe(true);
    expect(kws.some((k) => k.zh === '屋顶花园' && k.en.includes('roof garden'))).toBe(true);
  });

  it('resolveCaseCoverSrc 优先使用本地缓存图，其次本地附件，其次受控远程代理', () => {
    const baseCase: Case = {
      id: 1,
      project_id: 1,
      title: '测试案例',
      url: '',
      source: '',
      content: '',
      note: '',
      tags: [],
      category_shape: '',
      category_function: '',
      image_count: 1,
      created_at: '',
    };
    expect(resolveCaseCoverSrc({ ...baseCase, cover_image_id: 42 })).toBe('/api/v1/images/42/file');
    expect(
      resolveCaseCoverSrc({
        ...baseCase,
        external_meta: { coverUrl: '/api/v1/attachments/9/file' },
      }),
    ).toBe('/api/v1/attachments/9/file');
    expect(
      resolveCaseCoverSrc({
        ...baseCase,
        external_meta: { coverUrl: 'https://example.com/hero.jpg' },
      }),
    ).toBe('/api/v1/cases/image-proxy?url=https%3A%2F%2Fexample.com%2Fhero.jpg');
  });

  it('buildCaseStrategySync 将选中案例策略沉淀为下游字段并去重写入任务书待办表', () => {
    const picked: Case[] = [
      {
        id: 11,
        project_id: 1,
        title: '上海油罐艺术中心',
        url: '',
        source: '内置原型库',
        content: '',
        note: '',
        tags: [],
        external_meta: {
          massingStrategy: '保留独立工业筒体，以覆土裙房统一串联',
          takeaways: '工业遗存保留物作为广场视觉焦点',
        },
        category_shape: '散点组团',
        category_function: '自由漫游',
        image_count: 0,
        created_at: '',
      },
    ];

    const first = buildCaseStrategySync(picked, {});
    expect(first.strategies).toHaveLength(2);
    expect(first.addedChecklistCount).toBe(2);
    expect(first.nextBriefSpec.checklist).toHaveLength(2);

    // 再次同步同批案例应自动去重，不重复追加待办
    const second = buildCaseStrategySync(picked, { briefSpec: first.nextBriefSpec });
    expect(second.addedChecklistCount).toBe(0);
    expect(second.nextBriefSpec.checklist).toHaveLength(2);
  });
});
