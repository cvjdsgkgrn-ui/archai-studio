// 严格工程化的第一道护栏：边界（eslint-plugin-boundaries v7 语法）。
// core 不许 import api/web/框架；api 不许 import web；web 只许走 HTTP 客户端。
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'server/**',
      'client/**',
      'test/**',
      'desktop/**',
      'desktop-tauri/**',
      'bridge/**',
      'outbox/**',
      'docs/**',
      'apps/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/**/*.ts', 'packages/**/*.tsx'],
    plugins: { boundaries },
    settings: {
      'boundaries/include': ['packages/**/*.ts', 'packages/**/*.tsx'],
      'boundaries/elements': [
        { type: 'core', pattern: 'packages/core/src/**', partialMatch: false },
        { type: 'api', pattern: 'packages/api/src/**', partialMatch: false },
        { type: 'web', pattern: 'packages/web/src/**', partialMatch: false },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            {
              from: { element: { type: 'core' } },
              allow: [{ to: { element: { type: 'core' } } }],
            },
            {
              from: { element: { type: 'api' } },
              allow: [{ to: { element: { type: 'core' } } }, { to: { element: { type: 'api' } } }],
            },
            {
              from: { element: { type: 'web' } },
              allow: [{ to: { element: { type: 'core' } } }, { to: { element: { type: 'web' } } }],
            },
          ],
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      // 下划线前缀 = 「有意不用」。解构里丢掉某个字段（const { apiKey: _x, ...rest } = s）
      // 是最常见的场景，ignoreRestSiblings 就是为它存在的。
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    // PDF/DOCX 文本抽取要按字节匹配控制字符，这是格式本身决定的，不是笔误。
    files: ['packages/api/src/modules/attachment/pdftext.ts'],
    rules: { 'no-control-regex': 'off' },
  },
  {
    // core 是纯算法层：不许碰 Node 内置 IO 与任何框架。
    // 放在单独一条里，只对 core 生效——api/web 需要 fs、@nestjs、react。
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'http', 'https', 'crypto'],
              message: 'core 必须是纯函数层，不碰 IO',
            },
            {
              group: ['@nestjs/*', 'react', 'react-dom', 'fastify', 'express'],
              message: 'core 不依赖框架',
            },
            {
              group: ['@archai/api', '@archai/web'],
              message: 'core 不许反向依赖上层',
            },
            {
              group: ['@nestjs/swagger', 'nestjs-zod', 'class-validator'],
              message: 'core 用原生 zod，不绑 Nest 生态',
            },
          ],
        },
      ],
    },
  },
);