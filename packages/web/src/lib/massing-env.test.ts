import { describe, expect, it } from 'vitest';
import {
  computeClipPlaneSpec,
  computeSunPosition,
  formatSolarHour,
} from './massing-env.js';

describe('massing-env 日照分析与剖切面纯函数', () => {
  it('computeSunPosition 正确计算北纬 35° 冬至/夏至正午太阳高度角与方位角', () => {
    const winterNoon = computeSunPosition(35, 'winter', 12, 100);
    expect(winterNoon.elevationDeg).toBeCloseTo(31.6, 1);
    expect(winterNoon.azimuthDeg).toBeCloseTo(180, 0);
    expect(winterNoon.z).toBeGreaterThan(0);
    expect(winterNoon.isDaylight).toBe(true);

    const summerNoon = computeSunPosition(35, 'summer', 12, 100);
    expect(summerNoon.elevationDeg).toBeCloseTo(78.4, 1);
    expect(summerNoon.y).toBeGreaterThan(winterNoon.y);
  });

  it('computeSunPosition 上午偏东(+X)、下午偏西(-X)', () => {
    const morning = computeSunPosition(31, 'equinox', 9);
    const afternoon = computeSunPosition(31, 'equinox', 15);
    expect(morning.x).toBeGreaterThan(0);
    expect(morning.azimuthDeg).toBeGreaterThan(90);
    expect(morning.azimuthDeg).toBeLessThan(180);

    expect(afternoon.x).toBeLessThan(0);
    expect(afternoon.azimuthDeg).toBeGreaterThan(180);
    expect(afternoon.azimuthDeg).toBeLessThan(270);
  });

  it('formatSolarHour 将小数小时格式化为 HH:MM', () => {
    expect(formatSolarHour(8)).toBe('08:00');
    expect(formatSolarHour(13.5)).toBe('13:30');
    expect(formatSolarHour(16)).toBe('16:00');
  });

  it('computeClipPlaneSpec 按轴向计算剖切法线与距离', () => {
    expect(computeClipPlaneSpec('none', 0.5, 80, 60, 20)).toBeNull();
    expect(computeClipPlaneSpec('x', 0.5, 80, 60, 20)).toEqual({
      normal: [-1, 0, 0],
      constant: 40,
      valueMeters: 40,
    });
    expect(computeClipPlaneSpec('y', 0.5, 80, 60, 20)).toEqual({
      normal: [0, -1, 0],
      constant: 10,
      valueMeters: 10,
    });
    expect(computeClipPlaneSpec('z', 0.25, 80, 60, 20)).toEqual({
      normal: [0, 0, -1],
      constant: 15,
      valueMeters: 15,
    });
  });
});
