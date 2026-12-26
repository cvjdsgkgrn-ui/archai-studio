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
const { getMock, postMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
}));

vi.mock('../../lib/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api.js')>();
  return { ...actual, api: { get: getMock, post: postMock } };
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
});
