import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// A folder may import only what the architecture overview allows. The patterns are matched against
// the text of the import, so they are written for the relative paths this repo uses.
const sharedMayNotImport = {
  patterns: [
    {
      group: ['**/server', '**/server/**', '**/web', '**/web/**'],
      message: 'src/shared is imported by both sides and imports neither of them.',
    },
  ],
}

const webMayImportOnlyTheAppType = {
  patterns: [
    {
      group: ['**/server', '**/server/**'],
      allowImportNames: ['AppType'],
      message: 'src/web imports nothing from the server except the type AppType.',
    },
  ],
}

const servicesMayNotImportTransport = {
  paths: [
    { name: 'hono', message: 'Services know nothing of HTTP.' },
    { name: 'ai', message: 'Services know nothing of the model.' },
  ],
  patterns: [
    { group: ['hono/*', '@hono/*'], message: 'Services know nothing of HTTP.' },
    { group: ['@ai-sdk/*', 'ai/*'], message: 'Services know nothing of the model.' },
  ],
}

export default tseslint.config(
  {
    ignores: ['dist/', 'data/', 'coverage/', 'playwright-report/', 'test-results/', '.harness/'],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // `import { type X } from 'm'` keeps `import 'm'` at run time under verbatimModuleSyntax,
      // which would pull server code into the browser bundle.
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
    },
  },
  {
    files: ['src/server/**', 'tests/**', 'e2e/**', 'scripts/**', '**/*.{js,mjs,cjs}', '*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/web/**', 'tests/web/**'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  { files: ['src/shared/**'], rules: { 'no-restricted-imports': ['error', sharedMayNotImport] } },
  {
    files: ['src/web/**'],
    rules: { 'no-restricted-imports': ['error', webMayImportOnlyTheAppType] },
  },
  {
    files: ['src/server/services/**'],
    rules: { 'no-restricted-imports': ['error', servicesMayNotImportTransport] },
  },
  prettier,
)
