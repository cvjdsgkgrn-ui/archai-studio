import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { StageStatus } from '@archai/core';
import { MaterialDrawerOverlay } from './MaterialDrawerOverlay.js';

const PROJECT_ID = 12;

describe('MaterialDrawerOverlay', () => {
  describe('紧凑悬浮卡模式（空间阶段）', () => {
    it('open=true 时渲染 5 项资料入口、计数徽标与状态标识，并支持点击收起', () => {
      const onClose = vi.fn();
      const done: Record<string, StageStatus> = {
        brief: 'done',
        cases: 'done',
        debate: 'pending',
        chain: 'done',
        assets: 'pending',
      };

      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="massing"
          lastSpatialStage="massing"
          open={true}
          onClose={onClose}
          done={done}
          stale={{
            cases: { reasons: ['任务书已更新'], upstream: ['brief'] },
          }}
          counts={{ cases: 3, debates: 2, chain: 15, assets: 0 }}
        />,
      );

      const aside = screen.getByLabelText('方案资料抽屉');
      expect(aside).toBeInTheDocument();
      expect(aside.className).toContain('hidden lg:block');

      const nav = screen.getByRole('navigation', { name: '方案资料入口' });
      const links = within(nav).getAllByRole('link');
      expect(links).toHaveLength(5);

      expect(links[0]).toHaveAttribute('href', '#/p/12/brief');
      expect(links[0]).toHaveTextContent('任务书');
      expect(within(links[0]!).getByText('✓')).toHaveClass('text-success');
      expect(within(links[0]!).getByText('已定稿')).toBeInTheDocument();

      expect(links[1]).toHaveAttribute('href', '#/p/12/cases');
      expect(links[1]).toHaveTextContent('案例库');
      expect(within(links[1]!).getByTitle('待同步：任务书已更新')).toHaveClass('bg-warning');
      expect(within(links[1]!).queryByText('✓')).not.toBeInTheDocument();
      expect(within(links[1]!).getByText('3 组')).toBeInTheDocument();

      expect(links[2]).toHaveAttribute('href', '#/p/12/debate');
      expect(links[2]).toHaveTextContent('辩论决策');
      expect(within(links[2]!).getByText('2 轮')).toBeInTheDocument();

      expect(links[3]).toHaveAttribute('href', '#/p/12/chain');
      expect(links[3]).toHaveTextContent('思维链');
      expect(within(links[3]!).getByText('15 条')).toBeInTheDocument();

      expect(links[4]).toHaveAttribute('href', '#/p/12/assets');
      expect(links[4]).toHaveTextContent('素材交付');
      expect(within(links[4]!).getByText('.ZIP/.MD')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '收起方案资料抽屉' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('open=false 时不渲染悬浮卡；后续手动切为 open=true 时移除默认小屏隐藏', () => {
      const { rerender } = render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="site"
          lastSpatialStage="site"
          open={false}
          onClose={() => undefined}
        />,
      );

      expect(screen.queryByLabelText('方案资料抽屉')).not.toBeInTheDocument();

      rerender(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="site"
          lastSpatialStage="site"
          open={true}
          onClose={() => undefined}
        />,
      );

      const aside = screen.getByLabelText('方案资料抽屉');
      expect(aside).toBeInTheDocument();
      expect(aside.className).not.toContain('hidden lg:block');
      expect(aside.className).toContain('block');
    });

    it('素材交付有计数时展示「{n} 项」徽标', () => {
      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="zoning"
          lastSpatialStage="zoning"
          open={true}
          onClose={() => undefined}
          counts={{ assets: 6 }}
        />,
      );

      const assetsLink = screen.getByRole('link', { name: /素材交付/ });
      expect(within(assetsLink).getByText('6 项')).toBeInTheDocument();
    });

    it('embedded=true 时以常规文档流（w-full shrink-0）渲染，不带 fixed 定位', () => {
      const onClose = vi.fn();
      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="massing"
          lastSpatialStage="massing"
          open={true}
          embedded={true}
          onClose={onClose}
        />,
      );

      const aside = screen.getByLabelText('方案资料抽屉');
      expect(aside.className).toContain('w-full');
      expect(aside.className).toContain('shrink-0');
      expect(aside.className).not.toContain('fixed');
      expect(aside.className).not.toContain('top-[62px]');
      expect(aside.className).not.toContain('w-[212px]');
      expect(aside.className).not.toContain('hidden lg:block');

      fireEvent.click(screen.getByRole('button', { name: '收起方案资料抽屉' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('宽幅纸面工作台抽屉模式（非空间阶段）', () => {
    it('渲染 5 项切换标签、当前高亮、返回全屏画布链接与正文内容（常规 1040px 标尺）', () => {
      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="cases"
          lastSpatialStage="massing"
          open={false}
          onClose={() => undefined}
          counts={{ cases: 4, debates: 1, chain: 8, assets: 2 }}
        >
          <div>案例库正文内容</div>
        </MaterialDrawerOverlay>,
      );

      const workbench = screen.getByLabelText('方案资料工作台');
      expect(workbench.className).toContain('max-w-[1040px]');
      expect(workbench.parentElement?.className).toContain('pt-2');
      expect(workbench.parentElement?.className).not.toContain('pt-[62px]');

      const tabsNav = screen.getByRole('navigation', { name: '方案资料切换' });
      const tabs = within(tabsNav).getAllByRole('link');
      expect(tabs).toHaveLength(5);

      const casesTab = within(tabsNav).getByRole('link', { name: /案例库/ });
      expect(casesTab).toHaveAttribute('aria-current', 'page');
      expect(casesTab.className).toContain('bg-accent');
      expect(casesTab.className).toContain('text-surface');

      const backLink = screen.getByRole('link', { name: /收起回全屏画布/ });
      expect(backLink).toHaveAttribute('href', '#/p/12/massing');

      const bodyText = screen.getByText('案例库正文内容');
      expect(bodyText).toBeInTheDocument();
      expect(bodyText.parentElement?.className).toContain('pb-24');
    });

    it('在 debate 辩论阶段自动放宽至 max-w-[1440px] 三栏宽幅标尺', () => {
      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="debate"
          lastSpatialStage="zoning"
          open={true}
          onClose={() => undefined}
        >
          <div>辩论三栏工作台</div>
        </MaterialDrawerOverlay>,
      );

      const workbench = screen.getByLabelText('方案资料工作台');
      expect(workbench.className).toContain('max-w-[1440px]');

      const backLink = screen.getByRole('link', { name: /收起回全屏画布/ });
      expect(backLink).toHaveAttribute('href', '#/p/12/zoning');
    });

    it('lastSpatialStage 为空或非空间阶段时安全回落至 site', () => {
      render(
        <MaterialDrawerOverlay
          projectId={PROJECT_ID}
          activeStage="brief"
          lastSpatialStage="cases"
          open={true}
          onClose={() => undefined}
        >
          <div>任务书正文</div>
        </MaterialDrawerOverlay>,
      );

      const backLink = screen.getByRole('link', { name: /收起回全屏画布/ });
      expect(backLink).toHaveAttribute('href', '#/p/12/site');
    });
  });
});
