import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { StageStatus } from '@archai/core';
import { SpatialModeDock } from './SpatialModeDock.js';

const PROJECT_ID = 7;

describe('SpatialModeDock', () => {
  it('按顺序渲染 5 个空间模式链接与全链路成果导出入口', () => {
    render(
      <SpatialModeDock projectId={PROJECT_ID} activeStage="massing" lastSpatialStage="massing" />,
    );

    const nav = screen.getByRole('navigation', { name: '空间模式坞' });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(6);

    const expected = [
      { text: '01 场地红线', href: '#/p/7/site' },
      { text: '02 功能分区', href: '#/p/7/zoning' },
      { text: '03 三维体块', href: '#/p/7/massing' },
      { text: '04 风格五立面', href: '#/p/7/style' },
      { text: '05 平面深化', href: '#/p/7/deepen' },
    ];

    expected.forEach((item, index) => {
      expect(links[index]).toHaveAttribute('href', item.href);
      expect(links[index]).toHaveTextContent(item.text);
    });

    const exportLink = screen.getByRole('link', { name: '全链路成果导出' });
    expect(exportLink).toHaveAttribute('href', '#/p/7/assets');
    expect(exportLink).toHaveTextContent('导出');
  });

  it('当前激活的空间模式拥有 aria-current="page" 与高对比选中样式', () => {
    render(
      <SpatialModeDock projectId={PROJECT_ID} activeStage="zoning" lastSpatialStage="zoning" />,
    );

    const zoningLink = screen.getByRole('link', { name: /02 功能分区/ });
    const siteLink = screen.getByRole('link', { name: /01 场地红线/ });

    expect(zoningLink).toHaveAttribute('aria-current', 'page');
    expect(zoningLink.className).toContain('bg-accent');
    expect(zoningLink.className).toContain('text-surface');

    expect(siteLink).not.toHaveAttribute('aria-current');
    expect(siteLink.className).toContain('text-muted');
  });

  it('非空间阶段打开抽屉时，柔和标注底层画布对应的 lastSpatialStage', () => {
    render(
      <SpatialModeDock projectId={PROJECT_ID} activeStage="debate" lastSpatialStage="massing" />,
    );

    const massingLink = screen.getByRole('link', { name: /03 三维体块/ });
    const siteLink = screen.getByRole('link', { name: /01 场地红线/ });

    expect(massingLink).not.toHaveAttribute('aria-current');
    expect(massingLink).toHaveAttribute('data-underneath', 'true');
    expect(massingLink.className).toContain('bg-terracotta-soft');
    expect(massingLink.className).toContain('text-terracotta');

    expect(siteLink).not.toHaveAttribute('data-underneath');
  });

  it('在 assets 阶段时导出入口标记为 aria-current="page"', () => {
    render(
      <SpatialModeDock projectId={PROJECT_ID} activeStage="assets" lastSpatialStage="deepen" />,
    );

    const exportLink = screen.getByRole('link', { name: '全链路成果导出' });
    expect(exportLink).toHaveAttribute('aria-current', 'page');
    expect(exportLink.className).toContain('bg-accent');

    const deepenLink = screen.getByRole('link', { name: /05 平面深化/ });
    expect(deepenLink).toHaveAttribute('data-underneath', 'true');
  });

  it('正确展示完成态绿点与待同步黄点，且 stale 优先于 done', () => {
    const done: Record<string, StageStatus> = {
      site: 'done',
      zoning: 'done',
      massing: 'pending',
      style: 'needs-human',
      deepen: 'pending',
    };

    render(
      <SpatialModeDock
        projectId={PROJECT_ID}
        activeStage="site"
        lastSpatialStage="site"
        done={done}
        stale={{
          zoning: { reasons: ['场地红线已更新'], upstream: ['site'] },
        }}
      />,
    );

    const siteLink = screen.getByRole('link', { name: /01 场地红线/ });
    const zoningLink = screen.getByRole('link', { name: /02 功能分区/ });
    const styleLink = screen.getByRole('link', { name: /04 风格五立面/ });
    const massingLink = screen.getByRole('link', { name: /03 三维体块/ });

    const doneDot = within(siteLink).getByTitle('已有产物');
    expect(doneDot.className).toContain('bg-success');

    const staleDot = within(zoningLink).getByTitle('待同步：场地红线已更新');
    expect(staleDot.className).toContain('bg-warning');
    expect(within(zoningLink).queryByTitle('已有产物')).not.toBeInTheDocument();

    const humanDot = within(styleLink).getByTitle('待人工');
    expect(humanDot.className).toContain('bg-warning');

    expect(within(massingLink).queryByTitle(/已有产物|待同步|待人工/)).not.toBeInTheDocument();
  });
});
