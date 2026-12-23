import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'preview-dist/**',
      'node_modules/**',
      'pnpm-lock.yaml',
      'src/core/ugoiraWorker/toWebpWorker.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        GM_openInTab: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: [
      'src/core/ugoiraWorker/pngWorkerFragment.js',
      'src/core/ugoiraWorker/webpWorkerFragment.js',
    ],
    languageOptions: {
      globals: {
        Module: 'readonly',
        UPNG: 'readonly',
      },
    },
  },
);
