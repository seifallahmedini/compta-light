import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import noNumberMoney from './packages/domain/eslint-rules/no-number-money.js';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'apps/api/drizzle/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    plugins: { compta: { rules: { 'no-number-money': noNumberMoney } } },
    rules: {
      'compta/no-number-money': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
