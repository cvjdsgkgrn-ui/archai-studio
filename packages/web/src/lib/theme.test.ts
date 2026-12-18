import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme } from './theme.js';

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  delete document.documentElement.dataset.theme;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  vi.restoreAllMocks();
});

describe('applyTheme', () => {
  it('dark 与 light 直接写入或清除 data-theme', () => {
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('auto 跟随系统深浅色并响应后续变化', () => {
    let listener: ((e: MediaQueryListEvent) => void) | null = null;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        media: '(prefers-color-scheme: dark)',
        onchange: null,
        addEventListener: (_: string, fn: EventListenerOrEventListenerObject) => {
          listener = fn as (e: MediaQueryListEvent) => void;
        },
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });

    applyTheme('auto');
    expect(document.documentElement.dataset.theme).toBe('dark');

    const onChange = listener as ((e: MediaQueryListEvent) => void) | null;
    onChange?.({ matches: false } as MediaQueryListEvent);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
