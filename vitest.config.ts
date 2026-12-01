import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // NestJS 的 DI 依赖装饰器元数据，esbuild 不发射它，必须走 swc。
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: {
    alias: {
      // 测试直接吃源码，不要求先 build core —— 否则改一行就要等一次编译
      '@archai/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // 每个 worker 用独立临时数据目录：legacy 模块在 import 时就会开库，
    // 并行 worker 抢同一个库会 locked 并 process.exit(1)。见 tests/setup.ts。
    setupFiles: ['tests/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts'],
      thresholds: { lines: 90, functions: 90 },
    },
  },
});