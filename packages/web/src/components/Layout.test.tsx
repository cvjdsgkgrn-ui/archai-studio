import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Layout } from './Layout.js';

// useMeta 的返回值要按用例切换，所以用 hoisted 的可变状态；
// 工厂里其余 query 一律不导出，迫使 TopBar / AppRail 走下面的占位桩。
const metaState = vi.hoisted(() => ({ error: null as Error | null }));

vi.mock('../lib/queries.js', () => ({
  useMeta: () => ({ data: {}, error: metaState.error }),
  useSettings: () => ({ data: { ui: { showGrid: true, density: 'comfortable', theme: 'light' } } }),
}));

// 这些子组件各自还依赖查询上下文，本用例只关心骨架拼装，打桩成带标识的占位。
vi.mock('./AppRail.js', () => ({ AppRail: () => <aside data-testid="app-rail" /> }));
vi.mock('./TopBar.js', () => ({ TopBar: () => <header data-testid="top-bar" /> }));
vi.mock('./AgentDrawer.js', () => ({ AgentDrawer: () => <div data-testid="agent-drawer" /> }));

afterEach(() => {
  metaState.error = null;
});

describe('Layout', () => {
  it('children 渲染在主列里', () => {
    render(
      <Layout route={{ name: 'projects' }}>
        <div>测试内容</div>
      </Layout>,
    );

    expect(screen.getByText('测试内容')).toBeInTheDocument();
  });

  it('useMeta 报错时出现 role="alert" 的错误提示', () => {
    metaState.error = new Error('/meta 不可用');

    render(
      <Layout route={{ name: 'projects' }}>
        <div>测试内容</div>
      </Layout>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('/meta 不可用');
  });

  it('正常时没有 role="alert"', () => {
    render(
      <Layout route={{ name: 'projects' }}>
        <div>测试内容</div>
      </Layout>,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('app-rail')).toBeInTheDocument();
    expect(screen.getByTestId('top-bar')).toBeInTheDocument();
  });

  it('项目路由下隐藏 AppRail 与 TopBar，保留画布内容、AgentDrawer 与错误提示', () => {
    metaState.error = new Error('/meta 暂时不可用');

    render(
      <Layout route={{ name: 'project', projectId: 3, stage: 'massing' }}>
        <div>全画布项目工作台</div>
      </Layout>,
    );

    expect(screen.queryByTestId('app-rail')).toBeNull();
    expect(screen.queryByTestId('top-bar')).toBeNull();
    expect(screen.getByText('全画布项目工作台')).toBeInTheDocument();
    expect(screen.getByTestId('agent-drawer')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('/meta 暂时不可用');
  });
});
