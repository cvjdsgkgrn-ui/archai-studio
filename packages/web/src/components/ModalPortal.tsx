import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * 将全屏模态框与顶层浮层统一挂载到 document.body，
 * 避免被页面布局容器、sticky 顶栏、侧栏或后渲染抽屉的层叠上下文/DOM 顺序遮挡。
 */
export function ModalPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}
