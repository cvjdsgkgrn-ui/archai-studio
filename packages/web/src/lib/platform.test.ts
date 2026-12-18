import { afterEach, describe, expect, it, vi } from 'vitest';

const g = globalThis as typeof globalThis & { process?: { argv?: string[] } };
const originalArgv = g.process?.argv;

function setArgv(argv: string[]): void {
  if (g.process) g.process.argv = argv;
  else g.process = { argv };
}

afterEach(() => {
  if (g.process && originalArgv !== undefined) g.process.argv = originalArgv;
  delete (window as Window & { __ARCHAI_DESKTOP__?: unknown }).__ARCHAI_DESKTOP__;
  vi.resetModules();
});

describe('platform', () => {
  it('浏览器默认环境没有内嵌标题栏', async () => {
    setArgv(['node']);
    const { hasInsetTitleBar } = await import('./platform.js');
    expect(hasInsetTitleBar).toBe(false);
  });

  it('识别 Tauri 注入的 titlebarInset 标志', async () => {
    setArgv(['node']);
    (window as Window & { __ARCHAI_DESKTOP__?: { titlebarInset: boolean } }).__ARCHAI_DESKTOP__ = {
      titlebarInset: true,
    };
    const { hasInsetTitleBar } = await import('./platform.js');
    expect(hasInsetTitleBar).toBe(true);
  });

  it('兼容 Electron 注入的 --archai-titlebar-inset=1 参数', async () => {
    setArgv(['electron', '--archai-titlebar-inset=1']);
    const { hasInsetTitleBar } = await import('./platform.js');
    expect(hasInsetTitleBar).toBe(true);
  });
});
