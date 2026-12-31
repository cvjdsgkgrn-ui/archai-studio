import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ProjectOverview } from '../lib/types.js';
import { UpstreamContextBar } from './UpstreamContextBar.js';

function makeOverview(over: Partial<ProjectOverview> = {}): ProjectOverview {
  return {
    project: {
      id: 7,
      name: '测试馆',
      brief: '一座三层社区图书馆，含阅览与展厅。',
      site: '东湖边',
      site_data: { area: 2400, width: 60, depth: 40 },
      archived: 0,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-02T00:00:00.000Z',
    },
    counts: {},
    latest: {
      zoning: {
        id: 11,
        project_id: 7,
        name: '分区 A',
        analysis: '',
        zones: [],
        svg: '',
        strategy: 'default',
        site_w: 60,
        site_d: 40,
        site_area: 2400,
        revision: 3,
        zone_count: 5,
        legacy_note: '',
        created_at: '2026-12-02T00:00:00.000Z',
      },
      massing: {
        id: 21,
        project_id: 7,
        zoning_id: 11,
        name: '体块 v2',
        blocks: [
          {
            id: 'b1',
            label: '主楼',
            mW: 20,
            mD: 20,
            ox: 0,
            oy: 0,
            layers: 3,
            floorH: 4,
            heights: [4, 4, 4],
            mH: 12,
            baseElev: 0,
            color: '#ccc',
            note: '',
          },
        ],
        levels: [],
        rules: { summary: { gfa: 1200 } },
        total_floor_area: 1200,
        revision: 2,
        created_at: '2026-12-02T00:00:00.000Z',
      },
      debate: null,
      style: null,
    },
    stages: {
      site: 'done',
      brief: 'done',
      zoning: 'done',
      massing: 'done',
      deepen: 'pending',
    },
    ...over,
  };
}

describe('UpstreamContextBar', () => {
  it('在非下游主干阶段（如 brief / cases）不渲染', () => {
    const { container } = render(
      <UpstreamContextBar projectId={7} stage="brief" overview={makeOverview()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('在 massing 阶段展示场地与最新分区锚点以及当前体块摘要', () => {
    render(<UpstreamContextBar projectId={7} stage="massing" overview={makeOverview()} />);
    const bar = screen.getByLabelText('上游上下文锚点');
    expect(within(bar).getByRole('link', { name: /1\. 场地.*2400 ㎡/ })).toBeInTheDocument();
    expect(within(bar).getByRole('link', { name: /5\. 分区.*分区 A · 5 区 · r3/ })).toBeInTheDocument();
    expect(within(bar).getByText('体块 v2 · 1 块 · 1200 ㎡ · r2')).toBeInTheDocument();
  });

  it('上游在 stale.upstream 中出现时高亮标记「已变」', () => {
    render(
      <UpstreamContextBar
        projectId={7}
        stage="deepen"
        overview={makeOverview({
          stale: {
            deepen: { reasons: ['体块方案已更新'], upstream: ['massing'] },
          },
        })}
      />,
    );
    const massingLink = screen.getByRole('link', { name: /6\. 体块.*已变/ });
    expect(massingLink).toBeInTheDocument();
  });

  it('开启 onlyWhenStale 时未过期不渲染，过期时正常展示', () => {
    const clean = render(
      <UpstreamContextBar projectId={7} stage="massing" overview={makeOverview()} onlyWhenStale />,
    );
    expect(clean.container).toBeEmptyDOMElement();
    clean.unmount();

    render(
      <UpstreamContextBar
        projectId={7}
        stage="massing"
        onlyWhenStale
        overview={makeOverview({
          stale: { massing: { reasons: ['场地已更新'], upstream: ['site'] } },
        })}
      />,
    );
    expect(screen.getByLabelText('上游上下文锚点')).toBeInTheDocument();
  });
});
