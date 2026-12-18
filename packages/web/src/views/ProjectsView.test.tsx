import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Project } from '../lib/types.js';
import { ProjectsView } from './ProjectsView.js';

// 视图只读 queries 的四个钩子；打桩后不需要 QueryClientProvider。
const mocks = vi.hoisted(() => ({
  useProjects: vi.fn(),
  useCreateProject: vi.fn(),
  useDeleteProject: vi.fn(),
  useUpdateProject: vi.fn(),
  useDuplicateProject: vi.fn(),
}));

vi.mock('../lib/queries.js', () => ({
  useProjects: mocks.useProjects,
  useCreateProject: mocks.useCreateProject,
  useDeleteProject: mocks.useDeleteProject,
  useUpdateProject: mocks.useUpdateProject,
  useDuplicateProject: mocks.useDuplicateProject,
}));

function makeProject(over: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    brief: null,
    site: null,
    site_data: {},
    archived: null,
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-10T02:00:00.000Z',
    case_count: 0,
    zoning_count: 0,
    image_count: 0,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useProjects.mockReturnValue({ data: [], isPending: false, error: null });
  mocks.useCreateProject.mockReturnValue({ mutate: vi.fn(), isPending: false, error: null });
  mocks.useDeleteProject.mockReturnValue({ mutate: vi.fn(), isPending: false, error: null });
  mocks.useUpdateProject.mockReturnValue({ mutate: vi.fn(), isPending: false, error: null });
  mocks.useDuplicateProject.mockReturnValue({ mutate: vi.fn(), isPending: false, error: null });
});

describe('ProjectsView', () => {
  it('渲染项目列表，两个项目的名字都出现', () => {
    mocks.useProjects.mockReturnValue({
      data: [
        makeProject({ id: 1, name: '苏州独墅湖美术馆' }),
        makeProject({ id: 2, name: '平江路社区中心' }),
      ],
      isPending: false,
      error: null,
    });

    render(<ProjectsView />);

    expect(screen.getByText('苏州独墅湖美术馆')).toBeInTheDocument();
    expect(screen.getByText('平江路社区中心')).toBeInTheDocument();
  });

  it('空列表时显示空态文案', () => {
    render(<ProjectsView />);

    expect(screen.getByText('还没有项目。在上面输入名称开始。')).toBeInTheDocument();
  });

  it('输入框为空时「新建项目」按钮是 disabled', () => {
    render(<ProjectsView />);

    expect(screen.getByRole('button', { name: '新建项目' })).toBeDisabled();
  });
});
