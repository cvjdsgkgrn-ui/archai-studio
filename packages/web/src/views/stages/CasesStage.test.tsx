import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CasesStage } from './CasesStage.js';

const PROJECT_ID = 3;

/** 只写页面真正读的字段，形状跟后端契约一致。 */
const CASES = [
  {
    id: 11,
    project_id: PROJECT_ID,
    title: '某美术馆',
    url: '',
    source: '手动录入',
    content: '单一体块的整体盒子，封闭立面，中庭串联公共空间。',
    note: '',
    tags: [],
    category_shape: '整体盒子',
    category_function: '中庭串联',
    image_count: 2,
    created_at: '2026-12-01T10:00:00+08:00',
  },
];

const META = {
  shapeDims: ['整体盒子', '体块咬合'],
  functionDims: ['中庭串联', '线性并联'],
};

// vi.mock 会被提升到 import 之前，桩函数得先用 vi.hoisted 建好。
const { useCasesMock, mutateMock } = vi.hoisted(() => ({
  useCasesMock: vi.fn(),
  mutateMock: vi.fn(),
}));

// 路径必须与 CasesStage.tsx 内部的 '../../lib/queries.js' 指向同一个模块。
vi.mock('../../lib/queries.js', () => ({
  useCases: useCasesMock,
  useMeta: () => ({ data: META }),
  useCreateCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useDeleteCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useClassifyCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useCasesMock.mockReturnValue({ data: CASES, isPending: false, error: null });
});

describe('CasesStage', () => {
  it('案例列表非空时渲染案例标题', () => {
    render(<CasesStage projectId={PROJECT_ID} />);

    expect(screen.getByText('某美术馆')).toBeInTheDocument();
    expect(screen.getByText('外形：整体盒子')).toBeInTheDocument();
  });

  it('列表为空时显示空态文案', () => {
    useCasesMock.mockReturnValue({ data: [], isPending: false, error: null });

    render(<CasesStage projectId={PROJECT_ID} />);

    expect(screen.getByText('还没有案例。')).toBeInTheDocument();
    expect(screen.queryByText('某美术馆')).not.toBeInTheDocument();
  });

  it('「添加案例」卡片与「添加」按钮存在', () => {
    useCasesMock.mockReturnValue({ data: [], isPending: false, error: null });

    render(<CasesStage projectId={PROJECT_ID} />);

    expect(screen.getByText('添加案例')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加' })).toBeInTheDocument();
  });
});
