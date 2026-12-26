import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './Button.js';
import { ModalPortal } from './ModalPortal.js';

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (accepted: boolean) => void;
}

/**
 * 应用内确认弹框。
 *
 * macOS Tauri 的 WKWebView（wry）未实现 runJavaScriptConfirmPanelWithMessage，
 * 原生 window.confirm() 会静默返回 false 导致删除/还原按钮全部失效；
 * 统一走页面内模态框可跨浏览器/Electron/Tauri 一致工作，并继承纸面与暗色 HUD 主题。
 */
function ConfirmDialog({
  open,
  title = '请确认',
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'danger',
  onConfirm,
  onCancel,
}: ConfirmOptions & {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[100] grid place-items-center bg-black/45 p-4 backdrop-blur-[1px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onCancel();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="archai-confirm-title"
          className="w-full max-w-md rounded-xl border border-line-strong bg-surface p-5 text-ink shadow-float"
        >
          <h2 id="archai-confirm-title" className="text-[14px] font-semibold text-ink">
            {title}
          </h2>
          <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-muted">{message}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button ref={cancelRef} size="sm" variant="secondary" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button size="sm" variant={tone} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

/**
 * 声明式确认 Hook：与 Promise<boolean> 用法同构，在单测和页面中无需额外 Provider。
 * 同一时间只保留一个待确认请求，前一个未关闭时新请求自动取消上一个。
 */
export function useConfirmDialog() {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    return () => {
      pendingRef.current?.resolve(false);
    };
  }, []);

  const askConfirm = useCallback((options: string | ConfirmOptions): Promise<boolean> => {
    const normalized: ConfirmOptions = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      setPending((prev) => {
        prev?.resolve(false);
        return { ...normalized, resolve };
      });
    });
  }, []);

  const close = useCallback((accepted: boolean) => {
    setPending((prev) => {
      prev?.resolve(accepted);
      return null;
    });
  }, []);

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={pending?.title}
      message={pending?.message ?? ''}
      confirmLabel={pending?.confirmLabel}
      cancelLabel={pending?.cancelLabel}
      tone={pending?.tone}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  );

  return { askConfirm, dialog };
}
