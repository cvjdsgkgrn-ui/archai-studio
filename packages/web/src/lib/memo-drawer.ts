/**
 * 备忘录抽屉开关状态的轻量全局事件通道。
 *
 * 与 agent-stage-prompts.ts 同构，供顶栏按钮与 MemoDrawer 解耦联动，
 * 避免在屏幕右下角常驻悬浮胶囊遮挡画布或检查器。
 */

type BoolListener = (open: boolean) => void;
type VoidListener = () => void;

const openListeners = new Set<BoolListener>();
const toggleListeners = new Set<VoidListener>();
const closeListeners = new Set<VoidListener>();
let memoOpen = false;

export function isMemoDrawerOpen(): boolean {
  return memoOpen;
}

export function setMemoDrawerOpenState(open: boolean): void {
  if (memoOpen === open) return;
  memoOpen = open;
  for (const fn of openListeners) fn(open);
}

export function subscribeMemoOpenState(fn: BoolListener): () => void {
  openListeners.add(fn);
  return () => {
    openListeners.delete(fn);
  };
}

export function toggleMemoDrawer(): void {
  for (const fn of toggleListeners) fn();
}

export function subscribeMemoToggle(fn: VoidListener): () => void {
  toggleListeners.add(fn);
  return () => {
    toggleListeners.delete(fn);
  };
}

export function closeMemoDrawer(): void {
  for (const fn of closeListeners) fn();
}

export function subscribeMemoClose(fn: VoidListener): () => void {
  closeListeners.add(fn);
  return () => {
    closeListeners.delete(fn);
  };
}
