import { resolve } from 'path';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Fixes a Vite/esbuild dep-optimizer bug (dev mode only) where the pre-bundled
 * shared chunk for @mui/material Box calls createTheme() at module evaluation
 * time before the lazy __esm init block for createTheme has run.
 *
 * Root cause: esbuild's chunk-splitting extracts shared code into a chunk where
 * `createTheme_default2` is imported as a live binding from chunk-S4RGAJLR.js.
 * That binding is set inside init_createTheme3/__esm, but the chunk never calls
 * init_createTheme3() before using it — so createTheme_default is undefined.
 *
 * Two-layer fix:
 *
 * Layer 1 (disk patch): detect the broken pattern when the file exists on disk,
 * patch it, then call next() so Vite serves the patched file through its own
 * pipeline. This preserves Vite's ?v= version-hash URL transforms on all imports
 * within the chunk — critical for preventing duplicate React module instances.
 *
 * Layer 2 (in-flight patch): intercept res.end() to patch the response body when
 * Vite serves a freshly-optimized chunk directly from its in-memory optimizer
 * result before writing to disk. This happens when the dep-optimizer cache is
 * invalidated (e.g. after `pnpm install` adds a new package), and the renderer
 * requests chunks while re-optimization is still running. The in-flight patch is
 * safe because it only modifies module-level call order — never import specifiers —
 * so Vite's ?v= hash transforms are already applied when our patch runs.
 *
 * Previous approach used res.end(patched) which bypassed Vite's pipeline, causing
 * the same chunk to be loaded twice (once without version hash via this middleware,
 * once with version hash via Vite's normal serving), producing two React copies.
 * The in-flight layer avoids this: it fires AFTER Vite's pipeline has already
 * applied ?v= transforms, so no duplicate-module issue arises.
 *
 * Idempotency: already-patched chunks (containing 'init_createTheme2') are passed
 * through unchanged by both layers.
 */
function fixMuiBoxInitOrderPlugin(): Plugin {
  const BROKEN_IMPORT = 'createTheme_default2 as createTheme_default';
  const PATCHED_MARKER = 'init_createTheme2';
  const BROKEN_CALL = /^var defaultTheme = createTheme_default\(\);/m;

  function tryPatch(content: string): string | null {
    if (
      content.includes(BROKEN_IMPORT) &&
      !content.includes(PATCHED_MARKER) &&
      BROKEN_CALL.test(content)
    ) {
      return content
        .replace(/(\s+)(init_generateUtilityClasses,)/, '$1init_createTheme2,\n$1$2')
        .replace(BROKEN_CALL, 'init_createTheme2();\nvar defaultTheme = createTheme_default();');
    }
    return null;
  }

  return {
    name: 'fix-mui-box-init-order',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(function fixMuiBoxMiddleware(req, res, next) {
        const url = req.url;
        // Only handle .vite/deps/chunk-*.js requests
        if (!url?.match(/\/node_modules\/\.vite\/deps\/chunk-[^?.]+\.js/)) {
          return next();
        }

        const chunkName = url.replace(/\?.*$/, '').replace(/.*\//, '');
        const chunkPath = resolve(__dirname, 'node_modules', '.vite', 'deps', chunkName);

        // Layer 1: patch disk file if it exists (fast path — covers the common case
        // where optimization completed before this request arrived).
        try {
          const disk = readFileSync(chunkPath, 'utf-8');
          const patched = tryPatch(disk);
          if (patched !== null) {
            writeFileSync(chunkPath, patched, 'utf-8');
            console.log(`[fix-mui-box-init-order] Patched ${chunkName} (disk)`);
          }
        } catch {
          // File not on disk yet — Layer 2 (in-flight) will handle it.
        }

        // Layer 2: intercept the response body so we can patch even when Vite
        // serves the chunk directly from its in-memory optimizer result.
        const origEnd = res.end.bind(res) as typeof res.end;
        let fired = false;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (res as any).end = function (
          data?: string | Buffer | Uint8Array,
          encodingOrCb?: BufferEncoding | (() => void),
          cb?: () => void
        ): typeof res {
          res.end = origEnd; // restore immediately to prevent re-entry
          if (fired || !data) return origEnd(data as string, encodingOrCb as BufferEncoding, cb);
          fired = true;

          const str =
            typeof data === 'string'
              ? data
              : Buffer.isBuffer(data)
                ? data.toString('utf-8')
                : Buffer.from(data as Uint8Array).toString('utf-8');

          const patched = tryPatch(str);
          if (patched !== null) {
            console.log(`[fix-mui-box-init-order] Patched ${chunkName} (in-flight)`);
            try {
              writeFileSync(chunkPath, patched, 'utf-8');
            } catch {
              // Disk write failure is non-fatal; in-flight patch already applied.
            }
            const buf = Buffer.from(patched, 'utf-8');
            if (res.getHeader('content-length')) {
              res.setHeader('content-length', buf.byteLength);
            }
            const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
            return origEnd(buf, callback as () => void);
          }

          return origEnd(data as string, encodingOrCb as BufferEncoding, cb);
        };

        next();
      });
    },
  };
}

// Read build-info.json generated by tools/gen-build-info.js (gitignored).
// This runs at Vite config evaluation time, so the values are baked into the bundle.
type BuildInfo = { isNightly: false } | { isNightly: true; commit: string; date: string };
const buildInfoPath = resolve(__dirname, 'src/main/build-info.json');
const buildInfo: BuildInfo = existsSync(buildInfoPath)
  ? (JSON.parse(readFileSync(buildInfoPath, 'utf8')) as BuildInfo)
  : { isNightly: false };

// electron-vite's `externalizeDepsPlugin` (driven by the `externalizeDeps` option
// below) is supposed to externalize every package.json `dependencies` entry
// automatically — keeping native-binary packages like better-sqlite3, sharp, and
// @notecove/mpc-native loadable from node_modules at runtime instead of bundled
// (bundling breaks their __dirname-relative binary/asset lookups, since a bundled
// chunk's __dirname points at dist-electron/main/chunks/, not the real package
// directory). Under rolldown-vite, that automatic injection silently gets lost —
// same underlying mergeConfig issue as the 'electron' external documented below —
// so it's recomputed and supplied explicitly here instead of trusting the plugin.
const pkgJson = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};
// Kept bundled intentionally (not external): bonjour-service (electron-builder's
// asar dep-traversal bug drops its transitive deps), chokidar v5 (ESM-only, needs
// Rollup's ESM->CJS transform), electron-updater (same asar dep-traversal bug).
const BUNDLED_DEPS = new Set(['bonjour-service', 'chokidar', 'electron-updater']);
const externalDeps = Object.keys(pkgJson.dependencies).filter((dep) => !BUNDLED_DEPS.has(dep));

export default defineConfig({
  main: {
    define: {
      __BUILD_INFO__: JSON.stringify(buildInfo),
    },
    build: {
      outDir: 'dist-electron/main',
      rollupOptions: {
        // Force-external native modules. fsevents was previously chokidar's
        // optional native dep; chokidar v5 no longer uses it, but the entry is
        // kept as a safety net for any other package that might reference it.
        // All other transitives reached from the bundled entries get inlined.
        //
        // @napi-rs/canvas is a special case: pdfjs-dist/legacy/build/pdf.mjs is
        // an ESM-only file that can't be require()'d, so Rollup bundles its
        // content into the main chunk. That pulls in @napi-rs/canvas/js-binding.js
        // whose platform-specific require() calls get hoisted to the top level by
        // Rollup — causing the x64 binary to be dlopen()'d on arm64 machines
        // (producing an arch-mismatch UnhandledPromiseRejectionWarning).
        // Keeping @napi-rs/canvas and its platform packages external ensures
        // Node resolves them from disk at runtime (where process.arch is checked
        // correctly by js-binding.js) rather than at bundle-hoist time.
        //
        // We externalize only the PLATFORM-SPECIFIC packages, not @napi-rs/canvas
        // itself. The main package (index.js + js-binding.js) is intentionally
        // bundled so it's inlined into the chunk and resolvable at runtime.
        // The platform packages (@napi-rs/canvas-darwin-arm64 etc.) are direct
        // dependencies of the desktop package, so they ARE installed and resolvable
        // from node_modules at runtime. Keeping them external means CommonJS plugin
        // does NOT hoist require('@napi-rs/canvas-darwin-x64') to the top level —
        // it stays inside the if (process.arch === 'x64') branch where it belongs.
        //
        // @napi-rs/canvas (the main package, not platform-specific) must ALSO be a
        // direct dependency in package.json (optionalDependencies). Even though its
        // JS code is bundled inline, pdfjs-dist uses
        //   process.getBuiltinModule("module").createRequire(__filename)("@napi-rs/canvas")
        // at module initialization to load the canvas polyfills (DOMMatrix etc.).
        // This is a pure Node.js runtime require that bypasses Rollup entirely — it
        // resolves @napi-rs/canvas by walking up node_modules from the chunk path.
        // If @napi-rs/canvas is not installed as a direct dep, this runtime require
        // fails, DOMMatrix is never polyfilled, and pdfjs-dist crashes at the
        // top-level `new DOMMatrix()` call.
        external: [
          // electron-vite's own preset plugin bakes 'electron' into its default
          // rollupOptions.external, but under rolldown-vite that default silently
          // gets lost during its mergeConfig(defaultConfig.build, build) merge —
          // 'electron' ends up bundled into a chunk, and its __dirname-relative
          // install.js/path.txt lookups then resolve against the wrong (chunk)
          // directory. It's not a package.json dependency (it's a devDependency),
          // so it isn't covered by `externalDeps` below and must be listed here.
          'electron',
          // Every package.json `dependencies` entry (see externalDeps above) —
          // covers better-sqlite3, sharp, @mongodb-js/zstd, @notecove/mpc-native,
          // @notecove/mac-tabs, and everything else with native bindings or
          // __dirname-relative asset loading that breaks when bundled.
          //
          // Matched as `dep` OR `dep/subpath`: a bare string only matches the exact id, so
          // subpath imports (e.g. `pdfjs-dist/legacy/build/pdf.mjs`) would otherwise be
          // bundled, and pdfjs then can't find its sibling `pdf.worker.mjs` at runtime.
          ...externalDeps.map(
            (dep) => new RegExp(`^${dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/.*)?$`)
          ),
          // fsevents is an optional transitive dep (not in package.json
          // `dependencies`), kept as a safety net for any package that references it.
          'fsevents',
          /^@napi-rs\/canvas-/,
        ],
        input: {
          // Use bootstrap as entry point to fix cwd issues on macOS Finder launch
          index: resolve(__dirname, 'src/main/bootstrap.ts'),
        },
        output: {
          format: 'cjs',
        },
      },
    },
    resolve: {
      alias: {
        '@': resolve('src/main'),
        '@shared': resolve('../shared/src'),
      },
    },
  },
  preload: {
    build: {
      outDir: 'dist-electron/preload',
      rollupOptions: {
        // See the matching comment in `main.build.rollupOptions.external` above:
        // electron-vite's default external list for 'electron' doesn't survive
        // its mergeConfig merge under rolldown-vite, so it must be explicit here too.
        external: ['electron'],
        input: {
          // Main app preload
          index: resolve(__dirname, 'src/preload/index.ts'),
          // Profile picker preload
          'profile-picker': resolve(__dirname, 'src/preload/profile-picker.ts'),
          // Legal dialog preload
          'legal-dialog': resolve(__dirname, 'src/preload/legal-dialog.ts'),
          // Splash window preload
          splash: resolve(__dirname, 'src/preload/splash.ts'),
        },
        output: {
          format: 'cjs',
        },
      },
    },
  },
  renderer: {
    publicDir: resolve(__dirname, 'public'),
    optimizeDeps: {
      // Force @tiptap/pm/history into the initial startup optimization so it
      // is never lazy-discovered during a browser request. Without this, Vite
      // detects the new import as a "missing dep" on first request and triggers
      // an on-the-fly re-optimization where it serves new chunks directly from
      // its in-memory optimizer result — before the fixMuiBoxInitOrderPlugin
      // middleware can patch the disk files. By including it here the optimizer
      // runs once at startup, chunks are already on disk when the browser makes
      // its first request, and the middleware patch always lands in time.
      include: ['@tiptap/pm/history'],
    },
    build: {
      outDir: 'dist-electron/renderer',
      // emptyOutDir must be explicit: Vite defaults to false when outDir is outside
      // the Vite root (src/renderer). Without this, stale artifacts (e.g. an old
      // profile-picker/ directory) are left behind, causing ASAR path resolution
      // failures when a same-named file and directory coexist.
      emptyOutDir: true,
      rollupOptions: {
        input: {
          // Main app window
          index: resolve(__dirname, 'src/renderer/index.html'),
          // Profile picker window (separate entry point)
          'profile-picker': resolve(__dirname, 'src/renderer/profile-picker/index.html'),
          // Legal dialog window (separate entry point)
          'legal-dialog': resolve(__dirname, 'src/renderer/legal-dialog/index.html'),
          // Splash window (separate entry point)
          splash: resolve(__dirname, 'src/renderer/splash/index.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': resolve('src/renderer'),
        '@shared': resolve('../shared/src'),
      },
    },
    plugins: [react(), fixMuiBoxInitOrderPlugin()],
  },
});
