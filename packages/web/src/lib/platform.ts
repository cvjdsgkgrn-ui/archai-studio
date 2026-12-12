// 桌面壳把运行环境通过 Chromium 的 additionalArguments 传进来，
// 浏览器里这些开关一个都没有。前端只读这几个值，不做环境嗅探。
//
// 为什么不用 navigator.userAgent 判断：打包后 UA 里也带 Electron，
// 但判断"要不要给红绿灯留位"靠的是 titleBarStyle，只有主进程知道。
const argv: string[] =
  typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : [];

function arg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/** 是否跑在 Electron 桌面壳里。 */
export const isDesktop = arg('archai-desktop') === '1';

/** 平台名（'darwin' | 'win32' | 'linux'）；浏览器里为 null。 */
export const platform: string | null = arg('archai-platform');

/**
 * 窗口是否用了 titleBarStyle: hiddenInset。
 * 为 true 时 macOS 的红绿灯浮在内容左上角，界面必须让出那块位置。
 */
export const hasInsetTitleBar = arg('archai-titlebar-inset') === '1';
