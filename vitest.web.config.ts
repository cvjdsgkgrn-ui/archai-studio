import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// 前端测试独立于 Node 侧：jsdom 只在这里启用，避免 API 测试多一层 DOM 开销。
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@archai/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/web/src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['packages/web/tests/setup.ts'],
  },
});
