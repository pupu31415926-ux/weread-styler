import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['*.user.js', '*.meta.js', 'node_modules/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-rest-params': 'off', // 画布与历史记录的包装函数需要原样转发 arguments
    },
  },
  { files: ['src/**'], languageOptions: { globals: { ...globals.browser, __VERSION__: 'readonly' } } },
  { files: ['scripts/**', 'tests/**', '*.config.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
