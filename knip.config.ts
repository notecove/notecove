import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    // --- root (tools / scripts) ---------------------------------------------
    '.': {
      entry: ['scripts/*.{js,cjs,mjs,ts,mts}'],
      project: ['scripts/**/*.{js,cjs,mjs,ts,mts}'],
      // node-gyp is invoked by the native addon packages' install/build scripts
      ignoreDependencies: ['node-gyp'],
    },

    // --- @notecove/shared ---------------------------------------------------
    'packages/shared': {
      ignore: [
        'src/suggestions/**', // WIP — not yet wired into the package exports
      ],
      ignoreDependencies: [
        // Only referenced inside a generated esbuild entry-file *string*
        // built at runtime by scripts/build-editor-bundle.js (for the iOS
        // tiptap-bundle.js output) — invisible to static import analysis.
        'y-prosemirror',
      ],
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
        // Renderer HTML entry points → TS entry files
        'src/renderer/src/main.tsx',
        'src/renderer/profile-picker/main.tsx',
        // Electron-vite config (used by build toolchain, not imported)
        'electron.vite.config.ts',
        // Screenshot / Playwright config
        'screenshot.config.ts',
        // Debug / dev scripts dropped in the package root
        'debug-*.js',
        // Package-level scripts
        'scripts/**/*.{js,mjs,ts,cjs}',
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
        'src/renderer/src/components/Settings/NearbySyncSettings.tsx',
        // knip can't trace imports through .d.ts re-exports; these .ts files
        // are consumed via electron.d.ts → ./electron chain
        'src/renderer/src/types/electron/*.ts',
      ],
      ignoreDependencies: [
        // Transitively required by @notecove/shared (markdown/frontmatter.ts imports it).
        // shared is consumed as compiled dist/, so knip can't trace the import; declared
        // as a direct desktop dep so electron-vite resolves it through pnpm.
        // hash-wasm: same situation — imported by shared's node-crypto-provider.ts (argon2id).
        'hash-wasm',
        'js-yaml',
        '@types/js-yaml',
        // Parked for upcoming work — see commit c8cf2ca3.
        '@fastify/merge-json-schemas',
        'json-schema-ref-resolver',
        // Sharp's transitive runtime dependency — not imported directly in TS source,
        // but required by sharp at runtime (libvips.js loads detect-libc). Listed as a
        // direct dep so electron-builder bundles it into the packaged app. See
        // packages/desktop/src/main/thumbnail/__tests__/sharp-loading.test.ts.
        'detect-libc',
        '@img/colour',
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

    // --- @notecove/mpc-native (C++ native addon — no TS entry points) --------
    'packages/mpc-native': {
      ignoreDependencies: ['node-addon-api'], // used by C++ bindings, not TS
      ignoreBinaries: ['electron-rebuild'], // electron-rebuild from @electron/rebuild in packages/desktop
    },

    // --- @notecove/mac-tabs (C++ native addon — no TS entry points) ----------
    'packages/mac-tabs': {
      ignoreDependencies: ['node-addon-api'], // used by C++ bindings, not TS
      ignoreBinaries: ['electron-rebuild'], // electron-rebuild from @electron/rebuild in packages/desktop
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
