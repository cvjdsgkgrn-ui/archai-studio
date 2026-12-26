import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  MetricStrip,
  Pane,
  SinglePaneLayout,
  StageWorkbench,
  SupportingPaneLayout,
} from './AdaptiveLayout.js';

beforeEach(() => {
  window.localStorage.clear();
});

describe('AdaptiveLayout 原语', () => {
  it('Pane 按 role 渲染语义标记、眉标、标题与动作区', () => {
    render(
      <Pane
        role="supporting"
        eyebrow="INSPECTOR"
        title="属性检查器"
        note="选中图元后编辑参数"
        actions={<button type="button">重置</button>}
      >
        <div>面板正文</div>
      </Pane>,
    );

    const section = screen.getByText('面板正文').closest('section');
    expect(section).toHaveAttribute('data-pane-role', 'supporting');
    expect(screen.getByText('INSPECTOR')).toBeInTheDocument();
    expect(screen.getByText('属性检查器')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重置' })).toBeInTheDocument();
  });

  it('SinglePaneLayout 与 SupportingPaneLayout 分别标记标准母版并渲染主辅区', () => {
    const { container } = render(
      <>
        <SinglePaneLayout>
          <div>单栏内容</div>
        </SinglePaneLayout>
        <SupportingPaneLayout
          primary={<div>主画布</div>}
          supporting={<div>右侧检查器</div>}
          stickySupporting
        />
      </>,
    );

    expect(container.querySelector('[data-layout-template="single-pane"]')).toHaveTextContent(
      '单栏内容',
    );
    const supporting = container.querySelector('[data-layout-template="supporting-pane"]');
    expect(supporting).toHaveTextContent('主画布');
    expect(supporting).toHaveTextContent('右侧检查器');
  });

  it('SupportingPaneLayout 支持分隔条键盘调宽、双击复原与一键折叠', () => {
    render(
      <SupportingPaneLayout
        storageKey="test-inspector"
        supportingTitle="属性栏"
        primary={<div>主画布</div>}
        supporting={<div>检查器内容</div>}
      />,
    );

    const separator = screen.getByRole('separator', { name: '调整属性栏宽度' });
    expect(separator).toHaveAttribute('aria-valuenow', '300');

    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expect(separator).toHaveAttribute('aria-valuenow', '316');

    fireEvent.doubleClick(separator);
    expect(separator).toHaveAttribute('aria-valuenow', '300');

    fireEvent.click(screen.getByRole('button', { name: '收起属性栏' }));
    expect(screen.queryByText('检查器内容')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开属性栏' }));
    expect(screen.getByText('检查器内容')).toBeInTheDocument();
  });

  it('StageWorkbench 按槽位渲染工具条、主区、检查器与指标条', () => {
    render(
      <StageWorkbench
        toolbar={<div>顶部工具条</div>}
        primary={<div>核心主区</div>}
        supporting={<div>辅助面板</div>}
        metrics={[{ label: '面积', value: '800 ㎡' }]}
        footer={<div>底部附加区</div>}
      />,
    );

    expect(screen.getByText('顶部工具条')).toBeInTheDocument();
    expect(screen.getByText('核心主区')).toBeInTheDocument();
    expect(screen.getByText('辅助面板')).toBeInTheDocument();
    expect(screen.getByText('800 ㎡')).toBeInTheDocument();
    expect(screen.getByText('底部附加区')).toBeInTheDocument();
  });

  it('MetricStrip 渲染等列标签与数值', () => {
    render(
      <MetricStrip
        columns={3}
        items={[
          { label: '占地合计', value: '1200 ㎡' },
          { label: '基地覆盖', value: '50%', tone: 'warning' },
          { label: '容积率', value: '1.8' },
        ]}
      />,
    );

    expect(screen.getByText('占地合计')).toBeInTheDocument();
    expect(screen.getByText('1200 ㎡')).toBeInTheDocument();
    expect(screen.getByText('50%')).toHaveClass('text-warning');
  });
});
