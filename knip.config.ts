import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    // --- root (tools / scripts) ---------------------------------------------
    '.': {
      entry: ['scripts/*.{js,cjs,mjs,ts,mts}'],
      project: ['scripts/**/*.{js,cjs,mjs,ts,mts}'],
      ignoreDependencies: ['renovate'],
      ignoreBinaries: ['renovate'],
    },

    // --- @notecove/shared ---------------------------------------------------
    'packages/shared': {
      entry: [
        // package.json exports are auto-detected; add what isn't in exports:
        // iOS editor bundle — built separately for WebView, not in package.json exports
        'src/ios-editor/editor.ts',
        // iOS bridge layer — consumed by Swift via the JS WebView bridge.
        // knip cannot see Swift callers so these must be declared as entry points.
        'src/ios-bridge/**/*.ts',
        // iOS editor extensions — exported for Swift API surface via the editor bundle.
        'src/ios-editor/extensions/*.ts',
        'src/ios-editor/nodes/*.ts',
        // Manual dev scripts — standalone, run directly, not imported by anything
        'src/__manual__/**/*.ts',
        // Dev / diagnostic tools
        'tools/**/*.ts',
        // Build scripts
        'scripts/**/*.{js,mjs,ts}',
        // Tests
        'src/**/__tests__/**/*.{ts,js}',
        'src/**/*.test.ts',
        // Enum-heavy files whose members are used cross-package (desktop imports via @notecove/shared).
        // knip can't trace enum member usage through the compiled dist/ output, so these are entry
        // points to prevent false "unused enum member" reports.
        'src/database/schema.ts',
        'src/logging/types.ts',
      ],
      // y-prosemirror IS used in src/markdown/prosemirror-to-yjs.ts (exported from package),
      // but knip can't trace it because package.json exports point to dist/ not src/.
      ignoreDependencies: ['y-prosemirror'],
    },

    // --- @notecove/desktop --------------------------------------------------
    'packages/desktop': {
      entry: [
        // Electron main process
        'src/main/bootstrap.ts',
        // Preload scripts
        'src/preload/index.ts',
        'src/preload/profile-picker.ts',
        'src/preload/legal-dialog.ts',
        'src/preload/splash.ts',
        // Renderer HTML entry points → TS entry files (main.tsx auto-detected via electron.vite.config.ts)
        'src/renderer/profile-picker/main.tsx',
        // Electron-vite config (used by build toolchain, not imported)
        'electron.vite.config.ts',
        // Screenshot / Playwright config
        'screenshot.config.ts',
        // Debug / dev scripts dropped in the package root
        'debug-*.js',
        // Package-level scripts
        'scripts/**/*.{js,ts}',
        // Dev / diagnostic tools
        'tools/**/*.ts',
        // E2E + Jest tests
        'e2e/**/*.spec.ts',
        // E2E test utilities — treat as test support API (not all exports are used by current specs)
        'e2e/utils/**/*.ts',
        'src/**/__tests__/**/*.{ts,tsx}',
        'src/**/*.test.{ts,tsx}',
      ],
      ignore: [
        // Intentionally parked features — not wired into bootstrap yet
        'src/main/migrate/**',
        'src/main/cli-integration/**',
        'src/main/import/**',
      ],
    },

    // --- @notecove/cli -------------------------------------------------------
    'packages/cli': {
      // src/index.ts is auto-detected from package.json "main"
      entry: ['src/**/__tests__/**/*.ts', 'src/**/*.test.ts'],
    },

    // --- @notecove/admin-cli ------------------------------------------------
    'packages/admin-cli': {
      // src/index.ts is auto-detected from package.json "main"
      entry: ['src/**/__tests__/**/*.ts', 'src/**/*.test.ts'],
    },

    // --- eslint-rules (no package.json) -------------------------------------
    'packages/eslint-rules': {
      entry: ['*.cjs', '__tests__/**/*.{cjs,ts}'],
      project: ['**/*.{cjs,ts}'],
    },

    // --- tools ---------------------------------------------------------------
    tools: {
      entry: ['*.{js,cjs,mjs}'],
      project: ['**/*.{js,cjs,mjs}'],
    },

    // --- website (VitePress — not analyzed) ---------------------------------
    website: {
      ignore: ['**'],
    },
  },
};

export default config;
