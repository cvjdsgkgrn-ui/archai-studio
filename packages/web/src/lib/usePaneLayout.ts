import { useCallback, useEffect, useState, type RefObject } from 'react';

export type ContainerBreakpoint = 'compact' | 'medium' | 'expanded' | 'large';

/**
 * 监听容器真实像素宽度（基于 ResizeObserver），按 M3 断点归类。
 * 相比 window.innerWidth，侧栏收起后能立即感知画布增宽。
 */
export function useContainerWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const update = (next: number) => {
      if (next > 0) setWidth(Math.round(next));
    };

    update(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return width;
}

export function classifyBreakpoint(width: number | null): ContainerBreakpoint {
  if (width === null || width >= 920) return 'large';
  if (width >= 720) return 'expanded';
  if (width >= 560) return 'medium';
  return 'compact';
}

export interface PersistedPaneState {
  width: number;
  collapsed: boolean;
}

function readStoredPane(
  storageKey: string,
  fallback: PersistedPaneState,
  minWidth: number,
  maxWidth: number,
): PersistedPaneState {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`archai:pane:${storageKey}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedPaneState>;
    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? Math.min(maxWidth, Math.max(minWidth, Math.round(parsed.width)))
        : fallback.width;
    const collapsed = typeof parsed.collapsed === 'boolean' ? parsed.collapsed : fallback.collapsed;
    return { width, collapsed };
  } catch {
    return fallback;
  }
}

export function usePersistedPaneState(
  storageKey: string | undefined,
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
) {
  const fallback: PersistedPaneState = { width: defaultWidth, collapsed: false };
  const [state, setState] = useState<PersistedPaneState>(() =>
    storageKey ? readStoredPane(storageKey, fallback, minWidth, maxWidth) : fallback,
  );

  const persist = useCallback(
    (next: PersistedPaneState) => {
      if (!storageKey || typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(`archai:pane:${storageKey}`, JSON.stringify(next));
      } catch {
        /* 隐私模式或存储满时静默降级 */
      }
    },
    [storageKey],
  );

  const setWidth = useCallback(
    (rawWidth: number) => {
      const clamped = Math.min(maxWidth, Math.max(minWidth, Math.round(rawWidth)));
      setState((prev) => {
        if (prev.width === clamped) return prev;
        const next = { ...prev, width: clamped };
        persist(next);
        return next;
      });
    },
    [maxWidth, minWidth, persist],
  );

  const setCollapsed = useCallback(
    (collapsed: boolean | ((prev: boolean) => boolean)) => {
      setState((prev) => {
        const nextCollapsed = typeof collapsed === 'function' ? collapsed(prev.collapsed) : collapsed;
        if (prev.collapsed === nextCollapsed) return prev;
        const next = { ...prev, collapsed: nextCollapsed };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  return { width: state.width, collapsed: state.collapsed, setWidth, setCollapsed };
}

/**
 * 绑定 ⌘/Ctrl + 指定按键的工作台布局快捷键（在输入框内自动跳过）。
 */
export function useLayoutShortcut(key: string, onTrigger: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key !== key) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      onTrigger();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, key, onTrigger]);
}
