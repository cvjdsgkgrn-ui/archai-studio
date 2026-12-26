// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Zone } from '../lib/types.js';
import { ZoneCanvas } from './ZoneCanvas.js';

afterEach(cleanup);

function makeZone(id: string, x: number, y: number, w: number, h: number): Zone {
  return {
    id,
    label: id,
    kind: 'volume',
    weight: 10,
    floors: 2,
    x,
    y,
    w,
    h,
    area: 100,
    color: '',
    note: '',
  };
}

function mockSvgRect(svg: SVGSVGElement, width = 500, height = 500) {
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

describe('ZoneCanvas 框选（5px 像素阈值）', () => {
  it('超大基地（200m）下 3px 轻微抖动不触发框选，而是清空选中', () => {
    const onSelectionChange = vi.fn();
    const zones = [makeZone('z1', 0, 0, 20, 20)];
    const { getByRole } = render(
      <ZoneCanvas
        zones={zones}
        siteW={200}
        siteD={200}
        siteArea={40000}
        selectedIds={['z1']}
        onSelectionChange={onSelectionChange}
        onChange={vi.fn()}
      />,
    );

    const svg = getByRole('group', { name: '分区平面画布' }) as unknown as SVGSVGElement;
    mockSvgRect(svg, 500, 500);

    // 3px 在 200m 基地里等于 1.2m（超过旧版 0.4m 阈值），但 ≤ 5px 不应触发框选
    fireEvent.pointerDown(svg, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(svg, { clientX: 53, clientY: 50 });
    fireEvent.pointerUp(svg, { clientX: 53, clientY: 50 });

    expect(onSelectionChange).toHaveBeenCalledWith([]);
  });

  it('极小基地（8m）下拖动超过 5px 正常框选命中分区', () => {
    const onSelectionChange = vi.fn();
    const zones = [makeZone('z1', 10, 10, 30, 30), makeZone('z2', 60, 60, 30, 30)];
    const { getByRole } = render(
      <ZoneCanvas
        zones={zones}
        siteW={8}
        siteD={8}
        siteArea={64}
        selectedIds={[]}
        onSelectionChange={onSelectionChange}
        onChange={vi.fn()}
      />,
    );

    const svg = getByRole('group', { name: '分区平面画布' }) as unknown as SVGSVGElement;
    mockSvgRect(svg, 500, 500);

    // 框选 [0..250px, 0..250px] → 覆盖 [0..50%, 0..50%]，仅命中 z1
    fireEvent.pointerDown(svg, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(svg, { clientX: 250, clientY: 250 });
    fireEvent.pointerUp(svg, { clientX: 250, clientY: 250 });

    expect(onSelectionChange).toHaveBeenCalledWith(['z1']);
  });

  it('按住 Shift 框选时追加到现有选区', () => {
    const onSelectionChange = vi.fn();
    const zones = [makeZone('z1', 10, 10, 20, 20), makeZone('z2', 70, 70, 20, 20)];
    const { getByRole } = render(
      <ZoneCanvas
        zones={zones}
        siteW={40}
        siteD={40}
        siteArea={1600}
        selectedIds={['z1']}
        onSelectionChange={onSelectionChange}
        onChange={vi.fn()}
      />,
    );

    const svg = getByRole('group', { name: '分区平面画布' }) as unknown as SVGSVGElement;
    mockSvgRect(svg, 500, 500);

    // Shift 框选右下角命中 z2，应合并为 ['z1', 'z2']
    fireEvent.pointerDown(svg, { button: 0, clientX: 300, clientY: 300, shiftKey: true });
    fireEvent.pointerMove(svg, { clientX: 480, clientY: 480, shiftKey: true });
    fireEvent.pointerUp(svg, { clientX: 480, clientY: 480, shiftKey: true });

    expect(onSelectionChange).toHaveBeenCalledWith(['z1', 'z2']);
  });
});
