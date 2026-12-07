import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Testing Library 不会在 vitest 里自动清理，多个用例之间必须卸载 DOM。
afterEach(() => cleanup());
