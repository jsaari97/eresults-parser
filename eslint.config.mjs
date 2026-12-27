import tseslint from '@typescript-eslint/eslint-plugin';
import prettier from 'eslint-config-prettier';

export default [
  {
    ignores: ['coverage/**', 'dist/**'],
  },
  ...tseslint.configs['flat/recommended'],
  prettier,
];
