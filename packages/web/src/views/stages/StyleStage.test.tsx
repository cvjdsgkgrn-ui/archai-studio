import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { StyleStage } from './StyleStage.js';

const createMutate = vi.fn();
const updateProjectMutateAsync = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useProject: () => ({
    data: {
      id: 4,
      name: '示例文化中心',
      site_data: {
        floorPlan: {
          version: 1,
          cutOffsetM: 1.2,
          gridX: 8,
          gridY: 8,
          axes: [
            { id: 'ax-1', label: '1', orientation: 'vertical', coord: 0 },
            { id: 'ax-2', label: '2', orientation: 'vertical', coord: 24 },
          ],
          walls: [
            {
              id: 'w-1',
              floor: 1,
              x1: 0,
              y1: 16,
              x2: 24,
              y2: 16,
              thicknessMm: 240,
              height: 4.2,
              kind: 'bearing',
              label: '南外墙',
            },
          ],
          openings: [
            {
              id: 'op-1',
              wallId: 'w-1',
              kind: 'window',
              offsetM: 8,
              widthM: 3.6,
              heightM: 1.8,
              sillHeightM: 0.9,
              swingDir: 1,
            },
          ],
          columns: [],
          stairs: [
            {
              id: 'st-1',
              label: '1#楼梯间',
              x: 16,
              y: 8,
              width: 3.6,
              depth: 6,
              rotDeg: 0,
              startFloor: 1,
              endFloor: 2,
              kind: 'double-flight',
            },
          ],
        },
      },
    },
    isPending: false,
    error: null,
  }),
  useMassings: () => ({
    data: [
      {
        id: 9,
        project_id: 4,
        zoning_id: null,
        name: '主展馆体块',
        blocks: [
          {
            id: 'b1',
            label: '主楼',
            mW: 24,
            mD: 16,
            ox: 0,
            oy: 0,
            layers: 2,
            floorH: 4.2,
            heights: [4.2, 4.2],
            mH: 8.4,
            baseElev: 0,
            color: '#cbd8ec',
            note: '',
          },
        ],
        levels: [
          { id: 'l1', name: '1F', elev: 0 },
          { id: 'l2', name: '2F', elev: 4.2 },
        ],
        rules: {},
        total_floor_area: 768,
        created_at: '2026-12-25T10:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useUpdateProject: () => ({
    mutateAsync: updateProjectMutateAsync,
    isPending: false,
    error: null,
  }),
  useStyles: () => ({
    data: [
      {
        id: 2,
        project_id: 4,
        leading: ['地域转译', '现代简约'],
        dims: [
          { label: '地域转译', score: 86, hits: ['粉墙黛瓦', '水院'] },
          { label: '现代简约', score: 74, hits: ['体块干净'] },
          { label: '生态自然', score: 62, hits: ['庭院绿化'] },
        ],
        suggestion: '建议控制屋面坡度并采用浅灰石材与木格栅。',
        mode: 'rules',
        created_at: '2026-12-22T09:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useCreateStyle: () => ({ mutate: createMutate, isPending: false, error: null }),
  useDeleteStyle: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  updateProjectMutateAsync.mockResolvedValue({});
});

describe('StyleStage', () => {
  it('展示风格倾向、六维雷达图、命中关键词并支持触发新一轮评估', () => {
    render(<StyleStage projectId={4} />);

    expect(screen.getByText('倾向：地域转译、现代简约')).toBeInTheDocument();
    expect(screen.getByText('建议控制屋面坡度并采用浅灰石材与木格栅。')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '风格维度雷达图' })).toBeInTheDocument();
    expect(screen.getByText('粉墙黛瓦')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '评估一次' }));
    expect(createMutate).toHaveBeenCalledTimes(1);
  });

  it('支持通过「让 Agent 深度评估」与「生成立面与材质控制项 →」唤起 AgentDrawer', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<StyleStage projectId={4} />);

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 深度评估' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('六维风格评估'),
        }),
      );

      fireEvent.click(screen.getByRole('button', { name: '生成立面与材质控制项 →' }));
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('地域转译、现代简约'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('支持立面/剖面切换、材质预设切换、图纸导出按钮与安全保存 facadeSpec', async () => {
    render(<StyleStage projectId={4} />);

    // 默认按「地域转译」自动匹配南立面与材质方案
    expect(screen.getByRole('img', { name: '南立面（主立面） 建筑图纸' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出分图层 .DXF（CAD）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出分层 .SVG' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出高清图（PNG）' })).toBeInTheDocument();

    // 切换至第五立面（屋顶与露台平面）并修改屋面饰面与露台构架
    fireEvent.click(screen.getByRole('button', { name: '第五立面（屋顶）' }));
    expect(screen.getByRole('img', { name: '第五立面（屋顶与露台平面） 建筑图纸' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('屋面饰面形式'), { target: { value: 'green' } });
    fireEvent.change(screen.getByLabelText('露台与屋顶构架'), { target: { value: 'skylight' } });

    // 切换至 A-A 剖面
    fireEvent.click(screen.getByRole('button', { name: 'A-A 剖面' }));
    expect(screen.getByRole('img', { name: 'A-A 横剖面 建筑图纸' })).toBeInTheDocument();

    // 切换材质预设并调整屋面饰面后保存
    fireEvent.click(screen.getByRole('button', { name: '工业 Loft · 红砖钢构' }));
    fireEvent.change(screen.getByLabelText('屋面饰面形式'), { target: { value: 'green' } });
    fireEvent.click(screen.getByRole('button', { name: '保存立面与材质方案' }));

    await waitFor(() => {
      expect(updateProjectMutateAsync).toHaveBeenCalledWith({
        id: 4,
        patch: {
          site_data: expect.objectContaining({
            facadeSpec: expect.objectContaining({
              version: 1,
              presetId: 'industrial-loft',
              roofFinish: 'green',
            }),
          }),
        },
      });
    });
  });
});
