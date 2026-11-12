import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

const testGlobals = {
  describe: 'readonly',
  it: 'readonly',
  test: 'readonly',
  expect: 'readonly',
  vi: 'readonly',
  beforeAll: 'readonly',
  afterAll: 'readonly',
  beforeEach: 'readonly',
  afterEach: 'readonly',
}

export default [
  { ignores: ['dist/**', '**/*.bak'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '18.2' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      'react/prop-types': 'off',
      // Apostrophes are everywhere in Italian copy; only guard against JSX typos.
      'react/no-unescaped-entities': ['error', { forbid: ['>', '}'] }],
      // Phase 1 starts in warning mode; tighten once the existing findings are fixed.
      'react-hooks/rules-of-hooks': 'warn',
      // Emotion's css prop (vite: jsxImportSource @emotion/react)
      'react/no-unknown-property': ['error', { ignore: ['css'] }],
      'react-hooks/exhaustive-deps': 'warn',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['src/test/**', '**/*.test.{js,jsx}'],
    languageOptions: { globals: { ...globals.node, ...testGlobals } },
  },
  {
    files: ['vite.config.js', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
]
