import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Button } from './Button.js';

describe('Button', () => {
  it('点击触发回调，默认是 button 而不是 submit', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>生成体块</Button>);
    const button = screen.getByRole('button', { name: '生成体块' });
    expect(button).toHaveAttribute('type', 'button');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('禁用态不触发回调', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        保存中…
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: '保存中…' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
