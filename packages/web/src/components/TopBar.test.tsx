import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TopBar } from './TopBar.js';

// 顶栏只依赖这两个 query，打桩后不需要 QueryClientProvider。
vi.mock('../lib/queries.js', () => ({
  useHealth: () => ({
    data: { version: '1.3.3', ai: { offline: true } },
    isPending: false,
    error: null,
  }),
  useProject: () => ({
    data: { id: 3, name: '街角小剧场' },
  }),
}));

describe('TopBar', () => {
  it('projects 路由的面包屑是「项目索引」，且不再重复渲染账号胶囊', () => {
    render(<TopBar route={{ name: 'projects' }} />);

    expect(screen.getByLabelText('面包屑')).toHaveTextContent('项目索引');
    expect(screen.queryByRole('button', { name: /登录 \/ 游客/ })).not.toBeInTheDocument();
  });

  it('project 路由的面包屑显示项目名', () => {
    render(<TopBar route={{ name: 'project', projectId: 3, stage: 'brief' }} />);

    const crumbs = screen.getByLabelText('面包屑');
    expect(crumbs).toHaveTextContent('街角小剧场');
    // brief 阶段映射到「任务书」，面包屑第三段
    expect(crumbs).toHaveTextContent('任务书');
  });

  it('settings 路由的面包屑显示二级分类', () => {
    render(<TopBar route={{ name: 'settings', section: 'data' }} />);

    const crumbs = screen.getByLabelText('面包屑');
    expect(crumbs).toHaveTextContent('设置');
    expect(crumbs).toHaveTextContent('数据与备份');
  });

  it('ai.offline 为 true 时状态胶囊显示「离线模式」', () => {
    render(<TopBar route={{ name: 'projects' }} />);

    expect(screen.getByText('离线模式')).toBeInTheDocument();
  });

  it('project 路由下顶栏收纳 Agent 与备忘录入口', () => {
    render(<TopBar route={{ name: 'project', projectId: 3, stage: 'massing' }} />);

    expect(screen.getByRole('button', { name: '打开 Agent 弹窗' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开备忘录' })).toBeInTheDocument();
  });
});
