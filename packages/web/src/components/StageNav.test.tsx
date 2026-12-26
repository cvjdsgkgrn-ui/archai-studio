import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { STAGES } from '@archai/core';
import type { StageStatus } from '@archai/core';
import { StageNav } from './StageNav.js';

const PROJECT_ID = 7;
const PROJECT_NAME = '独墅湖校区图书馆';

/** 进度条下方的「已完 / 总数」，例如「9 / 9」。 */
const progress = (text: string) => screen.getByText(new RegExp(`^${text}$`));

const allDone = (): Record<string, StageStatus> =>
  Object.fromEntries(STAGES.map((stage) => [stage.key, 'done' as StageStatus]));

describe('StageNav', () => {
  it('全部 done 时进度显示 10 / 10', () => {
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={allDone()}
      />,
    );

    expect(progress('10\\s*/\\s*10')).toBeInTheDocument();
  });

  it('needs-human 不计入完成数：9 个 done + 1 个 needs-human → 9 / 10', () => {
    const done: Record<string, StageStatus> = { ...allDone(), deepen: 'needs-human' };
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={done}
      />,
    );

    expect(progress('9\\s*/\\s*10')).toBeInTheDocument();
    // 圆点提示语跟着状态走：只有一个「待人工」，其余都是「已有产物」。
    expect(screen.getAllByTitle('待人工')).toHaveLength(1);
    expect(screen.getAllByTitle('已有产物')).toHaveLength(STAGES.length - 1);
  });

  it('done 为 undefined 时全部按 pending，显示 0 / 10', () => {
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={undefined}
      />,
    );

    expect(progress('0\\s*/\\s*10')).toBeInTheDocument();
    expect(screen.getAllByTitle('还没有产物')).toHaveLength(STAGES.length);
  });

  it('阶段项渲染出 STAGES.length（10）个', () => {
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={allDone()}
      />,
    );

    const nav = screen.getByRole('navigation', { name: '设计阶段' });
    const stageKeys = new Set(STAGES.map((stage) => stage.key));
    // nav 里还挂着「设计工具」的链接，按 href 末段的阶段 key 把它们排除掉。
    const stageLinks = within(nav)
      .getAllByRole('link')
      .filter((link) => stageKeys.has((link.getAttribute('href') ?? '').split('/').pop() ?? ''));

    expect(STAGES.length).toBe(10);
    expect(stageLinks).toHaveLength(STAGES.length);
  });

  it('进度区显示下一个未完成阶段（下一步 · 2. 任务书）', () => {
    const done: Record<string, StageStatus> = { ...allDone(), brief: 'pending' };
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={done}
      />,
    );

    expect(screen.getByText(/下一步 · 2\. 任务书/)).toBeInTheDocument();
  });

  it('全部阶段完成时进度区显示「全部阶段已完成」', () => {
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="brief"
        done={allDone()}
      />,
    );

    expect(screen.getByText(/全部阶段已完成/)).toBeInTheDocument();
  });

  it('传入 stale 过期信息时展示待同步提示语与底部待同步计数', () => {
    const done: Record<string, StageStatus> = {
      ...allDone(),
      zoning: 'needs-human',
      massing: 'needs-human',
    };
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="zoning"
        done={done}
        stale={{
          zoning: { reasons: ['场地红线已更新'], upstream: ['site'] },
          massing: { reasons: ['场地红线已更新', '任务书已更新'], upstream: ['site', 'brief'] },
        }}
      />,
    );

    expect(screen.getByTitle('待同步：场地红线已更新')).toBeInTheDocument();
    expect(screen.getByTitle('待同步：场地红线已更新、任务书已更新')).toBeInTheDocument();
    expect(screen.getByText('有 2 个阶段待同步')).toBeInTheDocument();
  });

  it('按设计主干/方案辅助/全局脉络三层分组，展示辅助计数并优先推荐主干下一步', () => {
    const done: Record<string, StageStatus> = {
      ...allDone(),
      cases: 'pending',
      zoning: 'pending',
    };
    render(
      <StageNav
        projectId={PROJECT_ID}
        projectName={PROJECT_NAME}
        current="site"
        done={done}
        counts={{ cases: 3, debates: 2, styles: 1, assets: 4, chain: 12 }}
      />,
    );

    expect(screen.getByText('设计主干')).toBeInTheDocument();
    expect(screen.getByText('方案辅助')).toBeInTheDocument();
    expect(screen.getByText('全局脉络')).toBeInTheDocument();
    expect(screen.queryByText('其他阶段')).not.toBeInTheDocument();

    // 头部显示主干完成度（5 项里 zoning pending → 4/5）
    expect(screen.getByText(/主干 4\/5/)).toBeInTheDocument();

    // 辅助与思维链条目展示实时计数徽标（精确断言挂在对应阶段链接内）
    const chainLink = screen.getByRole('link', { name: /思维链/ });
    const assetsLink = screen.getByRole('link', { name: /素材/ });
    expect(within(chainLink).getByText('12')).toBeInTheDocument();
    expect(within(assetsLink).getByText('4')).toBeInTheDocument();

    // cases(3) 与 zoning(5) 均未完成时，下一步应优先引导主干的「5. 分区」
    expect(screen.getByText(/下一步 · 5\. 分区/)).toBeInTheDocument();
  });
});
