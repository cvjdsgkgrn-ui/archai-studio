// 全局通知中心 + 跨界面模态窗口协调器（Toast、历史通知、命令面板、登录弹窗、快捷键说明）。
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ModalPortal } from './ModalPortal.js';

export type ToastTone = 'info' | 'ok' | 'warn' | 'error';

export interface NotificationItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
  createdAt: string;
}

export type AuthTab = 'login' | 'register' | 'redeem' | 'profile';

interface WorkspaceUiValue {
  notifications: NotificationItem[];
  toasts: NotificationItem[];
  unread: number;
  notify: (input: { tone?: ToastTone; title: string; detail?: string }) => void;
  dismissToast: (id: number) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  authOpen: boolean;
  authTab: AuthTab;
  openAuth: (tab?: AuthTab) => void;
  closeAuth: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
}

const NOOP = () => {};

const FALLBACK_UI: WorkspaceUiValue = {
  notifications: [],
  toasts: [],
  unread: 0,
  notify: NOOP,
  dismissToast: NOOP,
  markAllRead: NOOP,
  clearNotifications: NOOP,
  authOpen: false,
  authTab: 'login',
  openAuth: NOOP,
  closeAuth: NOOP,
  paletteOpen: false,
  setPaletteOpen: NOOP,
  shortcutsOpen: false,
  setShortcutsOpen: NOOP,
};

const WorkspaceUiContext = createContext<WorkspaceUiValue>(FALLBACK_UI);

export function useWorkspaceUi(): WorkspaceUiValue {
  return useContext(WorkspaceUiContext);
}

const TONE_CLASS: Record<ToastTone, string> = {
  info: 'border-line bg-surface text-ink',
  ok: 'border-success/35 bg-surface text-ink',
  warn: 'border-warning/35 bg-surface text-ink',
  error: 'border-danger/35 bg-surface text-danger',
};

const DOT_CLASS: Record<ToastTone, string> = {
  info: 'bg-accent',
  ok: 'bg-success',
  warn: 'bg-warning',
  error: 'bg-danger',
};

export function WorkspaceUiProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (input: { tone?: ToastTone; title: string; detail?: string }) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      const item: NotificationItem = {
        id,
        tone: input.tone ?? 'info',
        title: input.title,
        detail: input.detail,
        createdAt: new Date().toISOString(),
      };
      setNotifications((prev) => [item, ...prev].slice(0, 30));
      setToasts((prev) => [...prev.slice(-3), item]);
      setUnread((n) => n + 1);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  const markAllRead = useCallback(() => setUnread(0), []);
  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setUnread(0);
  }, []);

  const openAuth = useCallback((tab: AuthTab = 'login') => {
    setAuthTab(tab);
    setAuthOpen(true);
  }, []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);

  // 全局快捷键：⌘/Ctrl+K 命令面板、? 快捷键说明（彼此互斥）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((v) => {
          const next = !v;
          if (next) setShortcutsOpen(false);
          return next;
        });
        return;
      }
      if (event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        setShortcutsOpen((v) => {
          const next = !v;
          if (next) setPaletteOpen(false);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const value = useMemo<WorkspaceUiValue>(
    () => ({
      notifications,
      toasts,
      unread,
      notify,
      dismissToast,
      markAllRead,
      clearNotifications,
      authOpen,
      authTab,
      openAuth,
      closeAuth,
      paletteOpen,
      setPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
    }),
    [
      notifications,
      toasts,
      unread,
      notify,
      dismissToast,
      markAllRead,
      clearNotifications,
      authOpen,
      authTab,
      openAuth,
      closeAuth,
      paletteOpen,
      shortcutsOpen,
    ],
  );

  return (
    <WorkspaceUiContext.Provider value={value}>
      {children}
      {toasts.length ? (
        <ModalPortal>
          <div
            aria-live="polite"
            className="pointer-events-none fixed bottom-20 right-4 z-[110] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 sm:right-6"
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-float ${TONE_CLASS[toast.tone]}`}
              >
                <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[toast.tone]}`} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium leading-snug">{toast.title}</div>
                  {toast.detail ? (
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted">{toast.detail}</div>
                  ) : null}
                </div>
                <button
                  type="button"
                  aria-label="关闭通知"
                  onClick={() => dismissToast(toast.id)}
                  className="shrink-0 text-faint hover:text-ink"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </ModalPortal>
      ) : null}
    </WorkspaceUiContext.Provider>
  );
}
