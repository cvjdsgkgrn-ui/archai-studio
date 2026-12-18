import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * 全局渲染错误边界。
 *
 * 没有它，任何一个组件抛错都会让整页白屏，而用户看不到原因也拿不到可复制的信息。
 * 这里只做三件事：接住、显示原文、给一个重新加载的出口。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 控制台保留组件栈，便于本地排查；不把用户数据写进日志。
    console.error('[ArchAI] 界面渲染异常', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6 py-10">
        <div className="w-full max-w-xl rounded-xl border border-line bg-surface p-6 shadow-card">
          <div className="eyebrow mb-2">RENDER ERROR</div>
          <h1 className="m-0 text-[20px] font-semibold tracking-tight">界面遇到了一个异常</h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            数据没有丢失：它们都在本机数据库里。刷新页面通常可以恢复；如果反复出现，把下面的信息留下来。
          </p>
          <pre className="mt-4 max-h-48 overflow-auto rounded-[9px] border border-line bg-surface-2 p-3 text-[11px] leading-relaxed text-muted">
            {this.state.error.message}
          </pre>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="h-9 rounded-[9px] border border-accent bg-accent px-3.5 text-[12px] font-semibold text-surface hover:bg-accent-strong"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="h-9 rounded-[9px] border border-line-strong bg-surface px-3.5 text-[12px] font-semibold text-ink hover:bg-surface-2"
            >
              返回界面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
