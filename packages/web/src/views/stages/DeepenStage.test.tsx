import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeepenStage } from './DeepenStage.js';

const PROJECT_ID = 3;

/** 三条 GET 的假数据：只写页面真正读的字段，形状跟后端契约一致。 */
const DEEPEN = {
  ok: true,
  projectId: PROJECT_ID,
  instruction: {
    version: 'archai-deepen/1',
    blocks: [
      {
        id: 'z1',
        name: '测试体块',
        floors: [
          {
            level: '±0.000',
            heightMm: 3600,
            components: [{ id: 'z1_mass', type: 'mass', qty: 1 }],
          },
        ],
      },
    ],
    datum: { level: '±0.000', elevation: 0 },
    tolerance: { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 },
    units: 'mm',
  },
};

const CHECKLIST = {
  ok: true,
  projectId: PROJECT_ID,
  criteria: [
    { code: 'z1_qty', label: '测试体块 构件数', expected: 1, actual: '', kind: 'abs', unit: '个' },
  ],
};

const HISTORY = { ok: true, projectId: PROJECT_ID, runs: [] };

// vi.mock 会被提升到 import 之前，桩函数得先用 vi.hoisted 建好。
const { getMock, postMock, patchMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  patchMock: vi.fn(),
}));

vi.mock('../../lib/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api.js')>();
  return { ...actual, api: { get: getMock, post: postMock, patch: patchMock } };
});

/** 按 URL 尾段分派：三个接口前缀一样，只能从最长的那条往前比；查询串先剥掉再比。 */
function stubApi() {
  getMock.mockImplementation((path: string) => {
    const pathname = path.split('?')[0] ?? path;
    if (pathname.endsWith('/deepen/check-history')) return Promise.resolve(HISTORY);
    if (pathname.endsWith('/deepen/checklist')) return Promise.resolve(CHECKLIST);
    if (pathname.endsWith('/deepen')) return Promise.resolve(DEEPEN);
    return Promise.reject(new Error(`没有打桩的 URL：${path}`));
  });
  postMock.mockResolvedValue({ ok: false, projectId: PROJECT_ID, note: '本用例不提交判定' });
  patchMock.mockResolvedValue({ id: PROJECT_ID });
}

function renderStage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <DeepenStage projectId={PROJECT_ID} />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

/** 清单落地后「提交判定」才挂出来，等它等于等三条 query 都跑完。 */
async function settle() {
  return screen.findByRole('button', { name: '提交判定' });
}

beforeEach(() => {
  vi.clearAllMocks();
  stubApi();
});

describe('DeepenStage', () => {
  it('渲染后出现「深化」标题', async () => {
    renderStage();
    expect(screen.getByText('深化')).toBeInTheDocument();
    await settle();
  });

  it('一条判据对应一个 input[type=number]', async () => {
    const { container } = renderStage();
    await settle();

    // 柱网的两个输入在说明卡片里，判据的输入才在表格里；只数表格。
    expect(container.querySelectorAll('tbody input[type="number"]')).toHaveLength(1);
  });

  it('默认柱网 8×8 拼进两条查询', async () => {
    renderStage();
    await settle();

    expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen?columnGrid=8,8`);
    expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen/checklist?columnGrid=8,8`);
  });

  it('改柱网后按新跨度重取两条查询', async () => {
    const user = userEvent.setup();
    renderStage();
    await settle();

    const x = screen.getByLabelText('柱网 X 跨度');
    await user.clear(x);
    await user.type(x, '6');

    await waitFor(() =>
      expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen?columnGrid=6,8`),
    );
    expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen/checklist?columnGrid=6,8`);
  });

  it('柱网不合法时不拼查询串', async () => {
    const user = userEvent.setup();
    renderStage();
    await settle();

    await user.clear(screen.getByLabelText('柱网 X 跨度'));

    await waitFor(() => expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen`));
    expect(getMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/deepen/checklist`);
  });

  it('出现「提交判定」按钮', async () => {
    renderStage();
    const button = await settle();
    expect(button).toBeInTheDocument();
  });

  it('展示判据 code、按 code 批量回填并渲染逐项偏差明细', async () => {
    postMock.mockResolvedValueOnce({
      ok: true,
      projectId: PROJECT_ID,
      rows: [
        {
          label: '测试体块 构件数',
          expected: 1,
          actual: 2,
          delta: '+1 个',
          verdict: 'fail',
        },
      ],
      summary: { total: 1, pass: 0, fail: 1, unanswered: 0 },
      unanswered: [],
    });
    const user = userEvent.setup();
    renderStage();
    await settle();

    expect(screen.getByText('z1_qty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制回校模板 JSON' })).toBeEnabled();

    const box = screen.getByLabelText('实测 JSON');
    await user.click(box);
    await user.paste('{"z1_qty": 2}');
    await user.click(screen.getByRole('button', { name: '应用到实测列' }));
    await user.click(screen.getByRole('button', { name: '提交判定' }));

    expect(await screen.findByText('+1 个')).toBeInTheDocument();
    expect(screen.getByText('超差')).toBeInTheDocument();
  });

  it('粘贴非法 JSON 时给出格式错误提示且不崩溃', async () => {
    const user = userEvent.setup();
    renderStage();
    await settle();

    const box = screen.getByLabelText('实测 JSON');
    await user.click(box);
    await user.paste('{bad json');
    await user.click(screen.getByRole('button', { name: '应用到实测列' }));

    expect(screen.getByText('JSON 格式有错')).toBeInTheDocument();
  });

  it('回校出现超差项时支持一键唤起 Agent 诊断纠偏，并携带柱网与体块上下文', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      getMock.mockImplementation((path: string) => {
        const pathname = path.split('?')[0] ?? path;
        if (pathname.endsWith('/deepen/check-history')) return Promise.resolve(HISTORY);
        if (pathname.endsWith('/deepen/checklist')) return Promise.resolve(CHECKLIST);
        if (pathname.endsWith('/deepen')) return Promise.resolve(DEEPEN);
        if (pathname.endsWith('/massings')) {
          return Promise.resolve([{ id: 21, name: '主楼体量 v1', blocks: [] }]);
        }
        return Promise.reject(new Error(`没有打桩的 URL：${path}`));
      });
      postMock.mockResolvedValueOnce({
        ok: true,
        projectId: PROJECT_ID,
        rows: [
          {
            label: '测试体块 构件数',
            expected: 1,
            actual: 2,
            delta: '+1 个',
            verdict: 'fail',
          },
        ],
        summary: { total: 1, pass: 0, fail: 1, unanswered: 0 },
        unanswered: [],
      });

      const user = userEvent.setup();
      renderStage();
      await settle();

      const box = screen.getByLabelText('实测 JSON');
      await user.click(box);
      await user.paste('{"z1_qty": 2}');
      await user.click(screen.getByRole('button', { name: '应用到实测列' }));
      await user.click(screen.getByRole('button', { name: '提交判定' }));

      const fixBtn = await screen.findByRole('button', { name: '一键唤起 Agent 诊断纠偏' });
      await user.click(fixBtn);

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('柱网 8,8'),
        }),
      );
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('massingId=21');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('测试体块 构件数');
    } finally {
      unsub();
    }
  });

  it('上游过期时展示警告条并支持一键同步上游分区与体块并刷新深化', async () => {
    getMock.mockImplementation((path: string) => {
      const pathname = path.split('?')[0] ?? path;
      if (pathname.endsWith('/deepen/check-history')) return Promise.resolve(HISTORY);
      if (pathname.endsWith('/deepen/checklist')) return Promise.resolve(CHECKLIST);
      if (pathname.endsWith('/deepen')) return Promise.resolve(DEEPEN);
      if (pathname.endsWith('/overview')) {
        return Promise.resolve({
          stale: {
            zoning: { reasons: ['场地已更新'], upstream: ['site'] },
            massing: { reasons: ['分区已更新'], upstream: ['zoning'] },
            deepen: { reasons: ['上游体块已更新'], upstream: ['massing'] },
          },
        });
      }
      if (pathname.endsWith('/zonings')) return Promise.resolve([{ id: 7, name: '旧分区' }]);
      if (pathname.endsWith('/massings')) return Promise.resolve([{ id: 21, name: '旧体块', blocks: [] }]);
      if (pathname === `/projects/${PROJECT_ID}`) {
        return Promise.resolve({ id: PROJECT_ID, brief: '社区文化馆', site: '', site_data: {} });
      }
      return Promise.reject(new Error(`没有打桩的 URL：${path}`));
    });
    postMock.mockImplementation((path: string) => {
      if (path.endsWith('/zonings')) return Promise.resolve({ id: 88 });
      if (path.endsWith('/massings')) return Promise.resolve({ id: 99 });
      return Promise.resolve({ ok: true });
    });

    const user = userEvent.setup();
    renderStage();
    await settle();

    expect(
      await screen.findByText('上游设计条件或体块已更新，当前深化与回校可能已过期'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '一键同步上游并刷新深化' }));
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/zonings`,
        expect.objectContaining({ brief: '社区文化馆' }),
      );
      expect(postMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/massings`, {
        zoning_id: 88,
      });
    });
  });

  it('无体块空态时提供一键补齐分区与体块并深化按钮', async () => {
    getMock.mockImplementation((path: string) => {
      const pathname = path.split('?')[0] ?? path;
      if (pathname.endsWith('/deepen/check-history')) return Promise.resolve(HISTORY);
      if (pathname.endsWith('/deepen/checklist')) {
        return Promise.resolve({ ok: false, projectId: PROJECT_ID, note: '还没有体块' });
      }
      if (pathname.endsWith('/deepen')) {
        return Promise.resolve({ ok: false, projectId: PROJECT_ID, note: '请先生成体块' });
      }
      if (pathname.endsWith('/zonings')) return Promise.resolve([]);
      if (pathname.endsWith('/massings')) return Promise.resolve([]);
      if (pathname === `/projects/${PROJECT_ID}`) {
        return Promise.resolve({ id: PROJECT_ID, brief: '图书馆', site: '', site_data: {} });
      }
      return Promise.reject(new Error(`没有打桩的 URL：${path}`));
    });
    postMock.mockImplementation((path: string) => {
      if (path.endsWith('/zonings')) return Promise.resolve({ id: 55 });
      if (path.endsWith('/massings')) return Promise.resolve({ id: 66 });
      return Promise.resolve({ ok: true });
    });

    const user = userEvent.setup();
    renderStage();

    const quickBtn = await screen.findByRole('button', { name: '一键补齐分区与体块并深化' });
    await user.click(quickBtn);
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/zonings`,
        expect.objectContaining({ brief: '图书馆' }),
      );
      expect(postMock).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/massings`, {
        zoning_id: 55,
      });
    });
  });

  it('内置建筑平面图工作台：支持 GB/T 50104 剖切标高调整、画墙笔刷调高、放斜柱/侧拉柱并持久化保存', async () => {
    const user = userEvent.setup();
    renderStage();
    await settle();

    // 默认按 GB/T 50104 规范在 1F +1.20m 剖切
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.20 m）/)).toBeInTheDocument();

    // 切换快捷剖切标高 +1.5m
    await user.click(screen.getByRole('button', { name: '+1.5m' }));
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.50 m）/)).toBeInTheDocument();

    // 切换至画墙笔刷，校验墙高输入框存在并可调整
    await user.click(screen.getByRole('button', { name: '画墙笔刷' }));
    const wallH = screen.getByLabelText('笔刷墙高');
    expect(wallH).toBeInTheDocument();
    await user.clear(wallH);
    await user.type(wallH, '2.8');

    // 切换至放门窗模式，校验单开门/双开门/推拉门/常规窗/落地窗均可选
    await user.click(screen.getByRole('button', { name: '放门窗' }));
    expect(screen.getByRole('button', { name: '单开门' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '常规窗' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '落地窗' })).toBeInTheDocument();

    // 校验 2D + 3D 同步切换按钮存在
    expect(screen.getByRole('button', { name: '2D + 3D 同步' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3D 预览' })).toBeInTheDocument();

    // 校验修改后可直接导出的分组模型与分图层图纸按钮全部就绪
    expect(screen.getByRole('button', { name: '导出分组 .GLB' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出分组 .OBJ' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出分图层 .DXF（CAD）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出分层 .SVG' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出 2D 高清图（PNG）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出 3D 渲染图（PNG）' })).toBeInTheDocument();

    // 校验 2D SVG 包含完整语义分层组
    expect(document.getElementById('00_Grid_网格')).not.toBeNull();
    expect(document.getElementById('02_Axes_轴网')).not.toBeNull();
    expect(document.getElementById('03_Walls_墙体')).not.toBeNull();
    expect(document.getElementById('04_Openings_门窗')).not.toBeNull();
    expect(document.getElementById('05_Columns_结构柱')).not.toBeNull();
    expect(document.getElementById('06_Stairs_楼梯间')).not.toBeNull();

    // 切换至放柱模式，支持斜柱与侧拉柱
    await user.click(screen.getByRole('button', { name: '放柱' }));
    expect(screen.getByRole('button', { name: '斜柱' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '侧拉柱' })).toBeInTheDocument();

    // 保存平面构件到项目 site_data.floorPlan
    await user.click(screen.getByRole('button', { name: '保存平面构件' }));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}`,
        expect.objectContaining({
          site_data: expect.objectContaining({
            floorPlan: expect.objectContaining({
              version: 1,
              cutOffsetM: 1.5,
            }),
          }),
        }),
      );
    });
  });

  it('平面工作台支持撤销最近修改，且保存接口失败时不误标已保存', async () => {
    patchMock.mockRejectedValueOnce(new Error('模拟保存失败'));
    const user = userEvent.setup();
    renderStage();
    await settle();

    // 初始撤销按钮禁用
    const undoBtn = screen.getByRole('button', { name: '撤销' });
    expect(undoBtn).toBeDisabled();

    // 切换到 +1.5m 后可撤销回 +1.20m
    await user.click(screen.getByRole('button', { name: '+1.5m' }));
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.50 m）/)).toBeInTheDocument();
    expect(undoBtn).toBeEnabled();

    await user.click(undoBtn);
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.20 m）/)).toBeInTheDocument();

    // 再次修改并触发失败保存：必须保持「保存平面构件」可点，且展示失败提示
    await user.click(screen.getByRole('button', { name: '+1.8m' }));
    const saveBtn = screen.getByRole('button', { name: '保存平面构件' });
    await user.click(saveBtn);

    expect(await screen.findByText(/保存失败：模拟保存失败/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存平面构件' })).toBeEnabled();
  });

  it('平面工作台支持重做栈与 ⌘Z / ⌘⇧Z / ⌘S 快捷键（输入框聚焦时不劫持撤销）', async () => {
    const user = userEvent.setup();
    renderStage();
    await settle();

    const redoBtn = screen.getByRole('button', { name: '重做' });
    expect(redoBtn).toBeDisabled();

    // 切换到 +1.5m，然后用 Ctrl+Z 撤销回 +1.20m，此时重做可用
    await user.click(screen.getByRole('button', { name: '+1.5m' }));
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.50 m）/)).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.20 m）/)).toBeInTheDocument();
    expect(redoBtn).toBeEnabled();

    // 用 Ctrl+Shift+Z 重做回 +1.50m
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.50 m）/)).toBeInTheDocument();
    expect(redoBtn).toBeDisabled();

    // 聚焦在剖切高度输入框内按 Ctrl+Z，不应误触发画布撤销
    const cutInput = screen.getByLabelText('水平剖切偏移高度');
    await user.click(cutInput);
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByText(/1F 建筑平面图（剖切标高 \+1\.50 m）/)).toBeInTheDocument();

    // Ctrl+S 触发持久化保存
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}`,
        expect.objectContaining({
          site_data: expect.objectContaining({
            floorPlan: expect.objectContaining({
              cutOffsetM: 1.5,
            }),
          }),
        }),
      );
    });
  });
});
