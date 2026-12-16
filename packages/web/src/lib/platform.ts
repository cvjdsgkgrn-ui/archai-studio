// 桌面壳把运行环境通过 Chromium 的 additionalArguments 传进来，
// 浏览器里这些开关一个都没有。前端只读这一个判断，不做环境嗅探。
//
// 为什么不用 navigator.userAgent：打包后 UA 里也带 Electron，
// 但判断"要不要给红绿灯留位"靠的是 titleBarStyle，只有主进程知道。
const proc = (globalThis as { process?: { argv?: string[] } }).process;
const argv: string[] = proc && Array.isArray(proc.argv) ? proc.argv : [];

function arg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/**
 * 窗口是否用了 titleBarStyle: hiddenInset。
 * 为 true 时 macOS 的红绿灯浮在内容左上角，界面必须让出那块位置。
 *
 * isDesktop / platform 两个导出暂时用不上，等真需要时再加 —— 现在留着
 * 只会被 knip 报未引用，等于给自己留了个没人吃的口子。
 */
export const hasInsetTitleBar = arg('archai-titlebar-inset') === '1';
