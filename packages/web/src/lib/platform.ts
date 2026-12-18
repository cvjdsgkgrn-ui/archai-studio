// 桌面壳把运行环境注入到页面，浏览器里这些开关一个都没有。
// 前端只读这一个判断，不做 userAgent 嗅探。
//
// Electron 走 Chromium 的 additionalArguments（process.argv）；
// Tauri 在窗口初始化脚本里注入 window.__ARCHAI_DESKTOP__。
interface DesktopBridge {
  titlebarInset?: boolean;
}

const proc = (globalThis as { process?: { argv?: string[] } }).process;
const argv: string[] = proc && Array.isArray(proc.argv) ? proc.argv : [];

function arg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

const tauriDesktop =
  typeof window !== 'undefined'
    ? (window as Window & { __ARCHAI_DESKTOP__?: DesktopBridge }).__ARCHAI_DESKTOP__
    : undefined;

/**
 * 窗口是否启用了 macOS 透明/内嵌标题栏。
 * 为 true 时红绿灯浮在内容左上角，界面必须让出那块位置。
 */
export const hasInsetTitleBar =
  arg('archai-titlebar-inset') === '1' || tauriDesktop?.titlebarInset === true;
