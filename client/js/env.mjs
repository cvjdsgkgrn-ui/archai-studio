// 运行环境判断：同一份前端既跑在浏览器里（npm start），也跑在桌面壳里。
//
// 桌面壳（Electron）载入的是 http://127.0.0.1:随机端口，和浏览器版没有区别，
// 所以只在文案上区分：让装了安装包的人看到「重启应用」，而不是「跑 npm start」。
export const isDesktop = (() => {
  try {
    // Electron 会在 navigator.userAgent 里带 Electron/xx；不给壳开 nodeIntegration。
    return /Electron\//i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
})();

// 连不上本地服务时，最可能是哪种情况、该怎么办。
export const offlineHint = isDesktop
  ? '本地服务没有响应。关掉应用重新打开一次；仍然不行就把这个窗口截图发到 QQ 群 1090949083。'
  : '本地服务没有响应。回到终端确认 npm start 还在运行（默认 http://127.0.0.1:4399），然后刷新这一页。';

export const offlineTitle = isDesktop ? '本地服务没有启动' : '无法连接本地服务';
