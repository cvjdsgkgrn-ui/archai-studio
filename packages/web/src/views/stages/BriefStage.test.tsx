import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BriefStage } from './BriefStage.js';

const PROJECT_ID = 3;

/** 只写页面真正读的字段，形状跟后端契约一致。 */
const PROJECT = {
  id: PROJECT_ID,
  name: '街角小剧场',
  brief: '原文',
  site: '基地描述',
  site_data: { width: 60, depth: 40, street: '南侧' },
};

// vi.mock 会被提升到 import 之前，桩函数得先用 vi.hoisted 建好。
const { useProjectMock, mutateMock } = vi.hoisted(() => ({
  useProjectMock: vi.fn(),
  mutateMock: vi.fn(),
}));

// 路径必须与 BriefStage.tsx 内部的 '../../lib/queries.js' 指向同一个模块。
vi.mock('../../lib/queries.js', () => ({
  useProject: useProjectMock,
  useUpdateProject: () => ({ mutate: mutateMock, isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useProjectMock.mockReturnValue({ data: PROJECT });
});

describe('BriefStage', () => {
  it('项目名输入框回填项目名称', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    const nameInput = screen.getByDisplayValue('街角小剧场');
    expect(nameInput.tagName).toBe('INPUT');
  });

  it('「设计任务」文本域回填任务书原文', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    const briefBox = screen.getByDisplayValue('原文');
    expect(briefBox.tagName).toBe('TEXTAREA');
    expect(briefBox).toHaveValue('原文');
  });

  it('没有改动时「保存任务书」按钮是 disabled', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    expect(screen.getByRole('button', { name: '保存任务书' })).toBeDisabled();
  });
});
