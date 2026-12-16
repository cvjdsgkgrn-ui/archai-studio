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
});
