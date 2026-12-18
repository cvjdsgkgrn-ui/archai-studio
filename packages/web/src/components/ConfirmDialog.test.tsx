import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useConfirmDialog } from './ConfirmDialog.js';

function Demo({ onResult }: { onResult: (ok: boolean) => void }) {
  const { askConfirm, dialog } = useConfirmDialog();
  return (
    <div>
      <button
        type="button"
        onClick={async () => {
          onResult(
            await askConfirm({
              title: '删除确认',
              message: '确定删除这项？',
              confirmLabel: '删除',
            }),
          );
        }}
      >
        触发
      </button>
      {dialog}
    </div>
  );
}

describe('ConfirmDialog', () => {
  it('点确认返回 true', async () => {
    const onResult = vi.fn();
    render(<Demo onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: '触发' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('确定删除这项？');
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
  });

  it('按 Escape 或点取消返回 false', async () => {
    const onResult = vi.fn();
    render(<Demo onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: '触发' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });
});
