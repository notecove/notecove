import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const exhaustiveUpdateOrigin = require('../eslint-rules/exhaustive-update-origin.cjs');

// jsx-a11y rules are configured as 'warn' during the WCAG remediation effort
// (Phase A agents fix violations file-by-file; 'error' would block parallel commits).
// After all Phase A agents complete, upgrade to jsxA11y.flatConfigs.recommended.
const jsxA11yWarnConfig = {
  plugins: { 'jsx-a11y': jsxA11y },
  rules: Object.fromEntries(
    Object.entries(jsxA11y.flatConfigs.recommended.rules ?? {}).map(([rule, setting]) => {
      const [severity, ...options] = Array.isArray(setting) ? setting : [setting];
      // Keep the recommended options and 'off' rules; only downgrade errors to warnings
      return [rule, severity === 'off' || severity === 0 ? 'off' : ['warn', ...options]];
    })
  ),
};

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  jsxA11yWarnConfig,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      boundaries,
      notecove: {
        rules: {
          'exhaustive-update-origin': exhaustiveUpdateOrigin,
        },
      },
    },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2022,
      },
      parserOptions: {
        projectService: {
          // Excluded from tsconfig.json because it imports the notecove CLI sources
          allowDefaultProject: [
            'src/main/cli-server/__tests__/cli-sd-encryption-integration.test.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    settings: {
      react: {
        version: '18.2.0',
      },
      // Define architectural zones for eslint-plugin-boundaries
      // See ADR/architecture/data-flow.md
      'boundaries/elements': [
        { type: 'renderer', pattern: ['src/renderer/**'], mode: 'full' },
        { type: 'main', pattern: ['src/main/**'], mode: 'full' },
        { type: 'preload', pattern: ['src/preload/**'], mode: 'full' },
      ],
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      // Only the two rules from react-hooks v5 recommended; v7 added React Compiler
      // rules that require a React Compiler setup this project doesn't have.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowNullish: true },
      ],
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'notecove/exhaustive-update-origin': 'error',
      // React Compiler rules from react-hooks v7 — not applicable to React 18 codebase
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/static-components': 'off',
      'react-hooks/use-memo': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/incompatible-library': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/globals': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/error-boundaries': 'off',
      'react-hooks/set-state-in-render': 'off',
      'react-hooks/unsupported-syntax': 'off',
      'react-hooks/config': 'off',
      'react-hooks/gating': 'off',
      // Architectural boundary enforcement (ADR/architecture/data-flow.md)
      // Renderer must not import from main process code
      'boundaries/element-types': [
        'error',
        {
          default: 'allow',
          policies: [
            {
              from: ['renderer'],
              disallow: ['main'],
              message:
                'Renderer cannot import from main. Use IPC via window.electronAPI instead. See ADR/architecture/data-flow.md',
            },
          ],
        },
      ],
    },
  },
  {
    // Ban yjs in renderer files — editor files must use eslint-disable
    // See ADR/architecture/data-flow.md: UI must not access CRDT directly
    files: ['src/renderer/**/*.ts', 'src/renderer/**/*.tsx'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'yjs',
              message:
                'yjs is banned in renderer to prevent direct CRDT access. If this is a legitimate editor file, add an eslint-disable comment. See ADR/architecture/data-flow.md',
            },
          ],
        },
      ],
    },
  },
  {
    // All SD file I/O must go through getSdFileSystem() so encrypted storage
    // directories are transparently encrypted. Constructing the raw Node adapter
    // bypasses that and would write plaintext into an encrypted SD.
    files: ['src/main/**/*.ts'],
    ignores: ['src/main/storage/sd-file-system.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)node-fs-adapter(\\.js)?$',
              allowTypeImports: true,
              message:
                'Use getSdFileSystem() from storage/sd-file-system instead of constructing NodeFileSystemAdapter, so encrypted storage directories are honoured. See ADR on storage directory encryption.',
            },
          ],
        },
      ],
    },
  },
  {
    // Content reads/writes through raw fs would see ciphertext (or write plaintext) in an
    // encrypted SD. Use getSdFileSystem(). Files that only touch non-SD paths (app config,
    // user-selected files, caches, legacy migration tools) are allowlisted below.
    files: ['src/main/**/*.ts'],
    ignores: [
      'src/main/**/__tests__/**',
      'src/main/**/*.test.ts',
      'src/main/storage/node-fs-adapter.ts',
      // Files below do raw content I/O only on non-SD paths (or are legacy tooling)
      'src/main/config/manager.ts', // app config
      'src/main/instance-registry.ts', // per-instance registry in app data
      'src/main/incoming-share-handler.ts', // share files in app data
      'src/main/sd-folder-icon.ts', // desktop.ini at SD root: must stay plain for the OS
      'src/main/sd-id-migration.ts', // SD_ID / legacy .sd-id are plaintext by design
      'src/main/note-init.ts', // bundled welcome note
      'src/main/index.ts', // test-mode logs in /var/tmp
      'src/main/ipc/handlers/note-handlers.ts', // test-mode logs in /var/tmp
      'src/main/ipc/handlers/sync-handlers.ts', // user-chosen diagnostics export
      'src/main/ipc/handlers/media-handlers.ts', // user-selected source files
      'src/main/import/import-service.ts', // user-selected import sources
      'src/main/thumbnail/thumbnail-generator.ts', // thumbnail cache in app data
      'src/main/storage/migrate-flag-byte.ts', // standalone legacy migration script
      'src/main/migrate/**', // legacy v1->v2 layout migration; runs before any encryption
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.object.name=/^(fs|fsp|fsPromises|nodeFs)$/][callee.property.name=/^(readFile|readFileSync|writeFile|writeFileSync|appendFile|appendFileSync|createReadStream|createWriteStream|copyFile|copyFileSync)$/]',
          message:
            'Raw fs content I/O bypasses storage directory encryption. Use getSdFileSystem() for SD files; if this file never touches an SD, add it to the allowlist in eslint.config.mjs.',
        },
      ],
    },
  },
  {
    files: ['**/__tests__/**/*.ts', '**/__tests__/**/*.tsx', '**/*.test.ts', '**/*.test.tsx'],
    rules: {
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/unbound-method': 'off',
      // Tests may need yjs for testing editor code
      '@typescript-eslint/no-restricted-imports': 'off',
    },
  },
  {
    // ESLint's TypeScript parser struggles with types re-exported from .d.ts files
    // and some external packages (e.g. electron-updater). TypeScript's own type
    // checker handles these correctly (typecheck passes).
    files: [
      'src/renderer/**/*.ts',
      'src/renderer/**/*.tsx',
      'src/main/**/*.ts',
      'src/preload/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-redundant-type-constituents': 'off',
    },
  },
  {
    ignores: [
      '**/dist/**',
      '**/dist-electron/**',
      '**/build/**',
      '**/node_modules/**',
      '**/*.js',
      '**/__manual__/**',
    ],
  }
);
