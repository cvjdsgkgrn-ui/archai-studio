import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AgentStep } from '../../lib/types.js';
import { AgentArtifactCards, extractArtifactCards } from './AgentArtifactCards.js';

describe('AgentArtifactCards', () => {
  it('从场地、分区、体块、日照与风格轨迹中准确提炼建筑指标卡片并支持跳转精调', () => {
    const steps: AgentStep[] = [
      {
        round: 1,
        tool: 'get_site',
        args: {},
        ok: true,
        result: { area: 2400, vertices: 4, holes: [] },
      },
      {
        round: 2,
        tool: 'save_zoning',
        args: {},
        ok: true,
        result: {
          zoningId: 11,
          name: '方案 A · 沿街展开',
          siteArea: 2400,
          saved: true,
          zones: [{ area: 480 }, { area: 360 }],
        },
      },
      {
        round: 3,
        tool: 'save_massing',
        args: {},
        ok: true,
        result: {
          massingId: 5,
          name: '体块 v1',
          saved: true,
          summary: { blocks: 3, gfa: 2880, maxHeight: 16.2, far: 1.2 },
          blocks: [],
        },
      },
      {
        round: 4,
        tool: 'calc_sun_shadow',
        args: {},
        ok: true,
        result: { shadowLength: 31.4, ratio: 1.94, altitude: 27.3 },
      },
      {
        round: 5,
        tool: 'compute_style',
        args: {},
        ok: true,
        result: {
          leading: ['现代简约', '地域转译'],
          dims: [
            { label: '现代简约', score: 85 },
            { label: '地域转译', score: 72 },
            { label: '生态低碳', score: 40 },
          ],
        },
      },
    ];

    const cards = extractArtifactCards(steps);
    expect(cards.map((c) => c.key)).toEqual(['site', 'zoning', 'massing', 'solar', 'style']);

    const onOpenStage = vi.fn();
    render(<AgentArtifactCards steps={steps} canOpenStage onOpenStage={onOpenStage} />);

    expect(screen.getByText('2400 ㎡')).toBeInTheDocument();
    expect(screen.getByText('840 ㎡')).toBeInTheDocument();
    expect(screen.getByText('35%')).toBeInTheDocument();
    expect(screen.getByText('2880 ㎡')).toBeInTheDocument();
    expect(screen.getByText('16.2 m')).toBeInTheDocument();
    expect(screen.getByText('1.2')).toBeInTheDocument();
    expect(screen.getByText('31.4 m')).toBeInTheDocument();
    expect(screen.getByText('现代简约 · 地域转译')).toBeInTheDocument();

    const buttons = screen.getAllByRole('button', { name: '展开精调 ↗' });
    fireEvent.click(buttons[2]!);
    expect(onOpenStage).toHaveBeenCalledWith('massing');
  });

  it('当工具直接返回数值型 blocks/blockCount 时正确解析体块数，避免显示 0 块', () => {
    const steps: AgentStep[] = [
      {
        round: 1,
        tool: 'save_massing',
        args: {},
        ok: true,
        result: {
          massingId: 9,
          name: '体块方案 B',
          saved: true,
          blocks: 6,
          gfa: 4200,
          far: 1.5,
        },
      },
    ];
    render(<AgentArtifactCards steps={steps} canOpenStage onOpenStage={vi.fn()} />);
    expect(screen.getByText('6 块')).toBeInTheDocument();
    expect(screen.getByText('4200 ㎡')).toBeInTheDocument();
    expect(screen.queryByText('0 块')).not.toBeInTheDocument();
  });

  it('正确解析真实后端返回的 check_constraints 越界、totalFloorArea、site.area 与 get_deepen', () => {
    const steps: AgentStep[] = [
      {
        round: 1,
        tool: 'save_zoning',
        args: {},
        ok: true,
        result: {
          zoningId: 12,
          site: { w: 60, d: 40, area: 2400 },
          zones: [{ area: 600 }, { area: 600 }],
        },
      },
      {
        round: 2,
        tool: 'save_massing_form',
        args: {},
        ok: true,
        result: {
          saved: true,
          massingId: 8,
          updatedBlocks: 1,
          totalFloorArea: 3600,
          blocks: [
            {
              id: 'b1',
              mH: 15,
              rotDeg: 15,
              roof: { type: 'gable', height: 3 },
              hasSetback: true,
            },
          ],
        },
      },
      {
        round: 3,
        tool: 'check_constraints',
        args: {},
        ok: true,
        result: {
          movedOut: 2,
          blocksOutOfBounds: ['主展厅', '报告厅'],
          conflicts: ['南退线冲突'],
          ok: false,
        },
      },
      {
        round: 4,
        tool: 'get_deepen',
        args: {},
        ok: true,
        result: {
          ok: true,
          blocks: 2,
          floors: 6,
          totalComponents: 48,
          checklistCount: 9,
        },
      },
    ];
    render(<AgentArtifactCards steps={steps} canOpenStage onOpenStage={vi.fn()} />);
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('3600 ㎡')).toBeInTheDocument();
    expect(screen.getByText('坡屋顶×1 · 旋转×1 · 退台×1')).toBeInTheDocument();
    expect(screen.getByText('发现 3 处风险')).toBeInTheDocument();
    expect(screen.getByText('越界体块')).toBeInTheDocument();
    expect(screen.getAllByText('2 块')).toHaveLength(2);
    expect(screen.getByText('48 个')).toBeInTheDocument();
    expect(screen.getByText('9 条')).toBeInTheDocument();
  });

  it('正确渲染 save_debate 与 save_deepen_check 卡片并区分通过与偏差', () => {
    const steps: AgentStep[] = [
      {
        round: 1,
        tool: 'save_debate',
        args: {},
        ok: true,
        result: {
          saved: true,
          debateId: 3,
          direction: '沿街架空与内院退台',
          rounds: 4,
          confidence: 0.78,
          model: 'offline',
        },
      },
      {
        round: 2,
        tool: 'save_deepen_check',
        args: {},
        ok: true,
        result: {
          ok: true,
          saved: true,
          rows: [
            { label: '正负零标高', verdict: 'ok' },
            { label: '主楼高度', verdict: 'fail' },
          ],
          summary: { total: 2, pass: 1, fail: 1, unanswered: 3 },
          unanswered: ['a', 'b', 'c'],
        },
      },
    ];
    render(<AgentArtifactCards steps={steps} canOpenStage onOpenStage={vi.fn()} />);
    expect(screen.getByText('沿街架空与内院退台')).toBeInTheDocument();
    expect(screen.getByText('4 维')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(screen.getByText('回校发现 1 项偏差')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('3 项')).toBeInTheDocument();
  });

  it('忽略失败或被拦截的步骤，不渲染空容器', () => {
    const steps: AgentStep[] = [
      { round: 1, tool: 'save_zoning', args: {}, ok: false, result: { error: 'boom' } },
      { round: 2, tool: 'save_massing', args: {}, ok: true, blocked: true, result: {} },
    ];
    const { container } = render(
      <AgentArtifactCards steps={steps} canOpenStage onOpenStage={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
