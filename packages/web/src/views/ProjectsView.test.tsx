import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Project } from '../lib/types.js';
import { ProjectsView } from './ProjectsView.js';

// 视图只读 queries 的五个钩子；打桩后不需要 QueryClientProvider。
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
  useOptionalQueryClient: () => undefined,
  prefetchProjectEntry: vi.fn(),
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

  it('可展开方案模板并点击一键建档', () => {
    const createMutate = vi.fn();
    mocks.useCreateProject.mockReturnValue({
      mutate: createMutate,
      isPending: false,
      error: null,
    });

    render(<ProjectsView />);

    fireEvent.click(screen.getByRole('button', { name: '方案模板' }));
    fireEvent.click(screen.getByRole('button', { name: /滨水美术馆/ }));

    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]?.[0]).toMatchObject({
      name: '滨水美术馆（模板）',
      site_data: { width: 72, depth: 50, street: 'south' },
    });
  });

  it('支持按关键词筛选项目并在无匹配时展示空态', () => {
    mocks.useProjects.mockReturnValue({
      data: [
        makeProject({ id: 1, name: '苏州独墅湖美术馆', brief: '滨水展陈' }),
        makeProject({ id: 2, name: '平江路社区中心', brief: '社区阅览' }),
      ],
      isPending: false,
      error: null,
    });

    render(<ProjectsView />);

    const filterInput = screen.getByLabelText('筛选项目');
    fireEvent.change(filterInput, { target: { value: '美术馆' } });
    expect(screen.getByText('苏州独墅湖美术馆')).toBeInTheDocument();
    expect(screen.queryByText('平江路社区中心')).not.toBeInTheDocument();

    fireEvent.change(filterInput, { target: { value: '不存在的项目' } });
    expect(screen.getByText('没有匹配「不存在的项目」的项目。')).toBeInTheDocument();
  });

  it('支持内联重命名（Enter 提交）与归档切换', () => {
    const updateMutate = vi.fn();
    mocks.useUpdateProject.mockReturnValue({
      mutate: updateMutate,
      isPending: false,
      error: null,
    });
    mocks.useProjects.mockReturnValue({
      data: [makeProject({ id: 1, name: '旧剧场' })],
      isPending: false,
      error: null,
    });

    render(<ProjectsView />);

    fireEvent.click(screen.getByRole('button', { name: '重命名项目 旧剧场' }));
    const renameInput = screen.getByRole('textbox', { name: '重命名项目 旧剧场' });
    fireEvent.change(renameInput, { target: { value: '昆曲剧场' } });
    fireEvent.keyDown(renameInput, { key: 'Enter' });

    expect(updateMutate).toHaveBeenCalledWith(
      { id: 1, patch: { name: '昆曲剧场' } },
      expect.any(Object),
    );

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    fireEvent.click(screen.getByRole('button', { name: '归档项目 旧剧场' }));

    expect(updateMutate).toHaveBeenLastCalledWith(
      { id: 1, patch: { archived: true } },
      expect.any(Object),
    );
  });
});
