import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
    { label: '测试体块 构件数', expected: 1, actual: '', kind: 'abs', unit: '个' },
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

/** 按 URL 尾段分派：三个接口前缀一样，只能从最长的那条往前比。 */
function stubApi() {
  getMock.mockImplementation((path: string) => {
    if (path.endsWith('/deepen/check-history')) return Promise.resolve(HISTORY);
    if (path.endsWith('/deepen/checklist')) return Promise.resolve(CHECKLIST);
    if (path.endsWith('/deepen')) return Promise.resolve(DEEPEN);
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

    expect(container.querySelectorAll('input[type="number"]')).toHaveLength(1);
  });

  it('出现「提交判定」按钮', async () => {
    renderStage();
    const button = await settle();
    expect(button).toBeInTheDocument();
  });
});
