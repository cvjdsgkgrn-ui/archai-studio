// 死代码检测：CI 里跑，新增未引用导出直接红。
// 只覆盖新架构（packages/*）；遗留的 server/ client/ 等在 P7 退役，不进检查范围。
export default {
  workspaces: {
    '.': { entry: [], project: [] },
    'packages/core': { project: ['src/**/*.ts'] },
    'packages/api': {
      project: ['src/**/*.ts'],
      // schema.ts 里的表对象被同文件的 ALL_TABLES 引用；判定「文件内自用」即可，
      // 不用为它们编一个外部消费者。
      ignoreExportsUsedInFile: true,
    },
    'packages/web': { project: ['src/**/*.{ts,tsx}', 'src/**/*.css'] },
  },
  ignoreDependencies: [
    // 只在 tests/ 里用；knip project 不含 tests/
    '@nestjs/testing',
    'supertest',
    '@types/supertest',
    // 由 husky 调用，源码不 import
    'lint-staged',
    // 声明在 packages/api，但 tests/api/ 直接从根 workspace 借用
    'better-sqlite3',
    // 根目录的 vitest.web.config.ts 与 web 的 vite.config.ts 共用；
    // 包声明在 packages/web，根配置通过 workspace 提升解析。
    '@vitejs/plugin-react',
    'jsdom',
  ],
};