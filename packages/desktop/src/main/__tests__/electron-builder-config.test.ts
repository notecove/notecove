import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Parses a JSON5 file, handling // single-line comments and trailing commas.
 * Uses a state machine to avoid stripping // inside string literals (e.g. URLs).
 */
function parseJson5(content: string): Record<string, unknown> {
  let stripped = '';
  let inString = false;
  let i = 0;
  while (i < content.length) {
    const ch = content[i];
    if (inString) {
      if (ch === '\\') {
        // Escape sequence — copy both chars verbatim
        stripped += ch + (content[i + 1] ?? '');
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      stripped += ch;
    } else {
      if (ch === '"') {
        inString = true;
        stripped += ch;
      } else if (ch === '/' && content[i + 1] === '/') {
        // Single-line comment — skip to end of line
        while (i < content.length && content[i] !== '\n') i++;
        i--;
      } else {
        stripped += ch;
      }
    }
    i++;
  }
  const withoutTrailingCommas = stripped.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(withoutTrailingCommas) as Record<string, unknown>;
}

describe('electron-builder.json5 configuration', () => {
  let config: Record<string, unknown>;

  beforeAll(() => {
    const configPath = join(__dirname, '../../../electron-builder.json5');
    const content = readFileSync(configPath, 'utf-8');
    config = parseJson5(content);
  });

  describe('files allowlist', () => {
    // The asar must contain only runtime files. Each platform's files array
    // must include positive patterns for the runtime files and negative
    // patterns for cross-platform native binaries. This test guards against
    // accidentally removing a required pattern or adding dev artifacts.

    const requiredPositivePatterns = [
      'package.json',
      'dist-electron{,/**/*}',
      'icons{,/**/*}',
      'dev-app-update.yml',
    ];

    it('top-level files is an empty array (patterns must go in platform sections)', () => {
      const files = config['files'] as string[];
      expect(files).toEqual([]);
    });

    for (const platform of ['mac', 'win', 'linux'] as const) {
      describe(`${platform}.files`, () => {
        let files: string[];

        beforeAll(() => {
          const platformConfig = config[platform] as Record<string, unknown>;
          files = platformConfig['files'] as string[];
        });

        it('includes all required runtime file patterns', () => {
          for (const pattern of requiredPositivePatterns) {
            expect(files).toContain(pattern);
          }
        });

        it('does not include dev artifact patterns (no **/* catchall)', () => {
          // If **/* appears as a positive pattern, everything gets included
          const positivePatterns = files.filter((f) => !f.startsWith('!'));
          expect(positivePatterns).not.toContain('**/*');
        });

        it('excludes cross-platform better-sqlite3 build artifacts', () => {
          expect(files).toContain('!node_modules/better-sqlite3/build/Release/obj');
          expect(files).toContain('!node_modules/better-sqlite3/deps');
          expect(files).toContain('!node_modules/better-sqlite3/src');
        });
      });
    }
  });

  describe('mac.files arch exclusions (gh#102)', () => {
    // mac.files is shared by both the x64 and arm64 targets, so excluding the
    // "other" arch's prebuilt native binaries requires electron-builder's
    // ${arch} macro plus a minimatch extglob, not a literal arch name — a
    // literal would be correct for one target and a no-op (or wrong) for the
    // other. Without this, each arch's build also bundles the opposite arch's
    // better-sqlite3/sharp/canvas prebuilds, which is dead weight that still
    // trips macOS's "will not open in a future release" Rosetta warning,
    // since Gatekeeper scans every Mach-O binary in the bundle, not just the
    // ones actually loaded.
    let files: string[];

    beforeAll(() => {
      const macConfig = config['mac'] as Record<string, unknown>;
      files = macConfig['files'] as string[];
    });

    it('excludes the opposite arch better-sqlite3 prebuild', () => {
      expect(files).toContain('!node_modules/better-sqlite3/prebuilds/darwin-!(${arch}).node');
    });

    // These three are directory-level exclusions, so they need the {,/**/*}
    // suffix to actually exclude the directory's contents (see the
    // 'recursive exclusions' describe block below) — a bare
    // `sharp-darwin-!(${arch})` pattern only matches the directory entry
    // itself and silently keeps every file inside it.
    it('excludes the opposite arch sharp native module', () => {
      expect(files).toContain('!node_modules/@img/sharp-darwin-!(${arch}){,/**/*}');
    });

    it('excludes the opposite arch sharp-libvips native module', () => {
      expect(files).toContain('!node_modules/@img/sharp-libvips-darwin-!(${arch}){,/**/*}');
    });

    it('excludes the opposite arch @napi-rs/canvas native module, including pdfjs-dist nested copy', () => {
      expect(files).toContain('!node_modules/**/@napi-rs/canvas-darwin-!(${arch}){,/**/*}');
    });
  });

  describe('mac.files recursive exclusions (gh#102)', () => {
    // A bare directory-name glob (no {,/**/*} suffix) only matches the
    // directory entry itself in minimatch, not the files inside it — so
    // these cross-platform exclusions previously excluded nothing, and every
    // one of these packages' Linux/Windows/Android prebuilds was shipping
    // inside the Mac bundle. Verified against minimatch directly, and against
    // a real packaged .app, not just by reading the pattern.
    let files: string[];

    beforeAll(() => {
      const macConfig = config['mac'] as Record<string, unknown>;
      files = macConfig['files'] as string[];
    });

    it.each([
      '!node_modules/@img/sharp-linux-*{,/**/*}',
      '!node_modules/@img/sharp-win32-*{,/**/*}',
      '!node_modules/@img/sharp-libvips-linux-*{,/**/*}',
      '!node_modules/**/@napi-rs/canvas-linux-*{,/**/*}',
      '!node_modules/**/@napi-rs/canvas-win32-*{,/**/*}',
      '!node_modules/**/@napi-rs/canvas-android-*{,/**/*}',
    ])('includes the recursive-match suffix on %s', (pattern) => {
      expect(files).toContain(pattern);
    });
  });

  describe('extraResources cli better-sqlite3 arch exclusion (gh#102)', () => {
    // extraResources is a separate copy step from mac.files, so the CLI's
    // bundled better-sqlite3 needs its own arch exclusion or the mac arm64
    // build still ships cli/node_modules/better-sqlite3/prebuilds/darwin-x64.node.
    it('excludes the opposite arch darwin prebuild from the cli better-sqlite3 copy', () => {
      const extraResources = config['extraResources'] as Array<Record<string, unknown>>;
      const entry = extraResources.find((e) => e['to'] === 'cli/node_modules/better-sqlite3');
      expect(entry).toBeDefined();
      expect(entry?.['filter']).toContain('!prebuilds/darwin-!(${arch}).node');
    });

    it('excludes build/ from the cli better-sqlite3 copy (prebuilds always win at runtime)', () => {
      // better-sqlite3's binding.js tries prebuilds/<platform>-<arch>.node first and
      // only falls back to build/{Release,Debug}/better_sqlite3.node if no prebuild
      // exists. We always ship the matching prebuild, so build/ here is just a
      // locally-compiled (host-arch) binary that's never loaded — dead weight that
      // happened to be arm64 on this machine's x64 build.
      const extraResources = config['extraResources'] as Array<Record<string, unknown>>;
      const entry = extraResources.find((e) => e['to'] === 'cli/node_modules/better-sqlite3');
      expect(entry?.['filter']).toContain('!build{,/**/*}');
    });
  });

  describe('mac.files unused native-module build-cache exclusions (gh#102)', () => {
    // @notecove/mac-tabs and @notecove/mpc-native's package.json `main` points only
    // at build/Release/*.node (the module @electron/rebuild freshly compiles per
    // target arch). Their bin/<abi-version>/ directories are stale local build
    // caches from old tooling runs, gitignored, and never required by any code —
    // but electron-builder bundles all of node_modules regardless of .gitignore,
    // so they shipped as extra dead-weight Mach-O binaries (and, since they're not
    // arch-conditioned at all, the wrong arch's cached binary ends up in both
    // per-arch builds).
    let files: string[];

    beforeAll(() => {
      const macConfig = config['mac'] as Record<string, unknown>;
      files = macConfig['files'] as string[];
    });

    it.each([
      '!node_modules/@notecove/mac-tabs/bin{,/**/*}',
      '!node_modules/@notecove/mpc-native/bin{,/**/*}',
    ])('excludes %s', (pattern) => {
      expect(files).toContain(pattern);
    });

    it('excludes non-macOS onnxruntime-node binaries, including nested copies', () => {
      // onnxruntime-node's loader (bin/napi-v6/${process.platform}/${process.arch}/...)
      // ships linux/ and win32/ binaries too; those are pure bloat in a Mac build.
      // There is no darwin/x64 upstream, so unlike sharp/canvas/better-sqlite3 this
      // is a bloat-only fix, not an opposite-arch fix.
      expect(files).toContain('!node_modules/**/onnxruntime-node/bin/napi-v6/linux{,/**/*}');
      expect(files).toContain('!node_modules/**/onnxruntime-node/bin/napi-v6/win32{,/**/*}');
    });
  });

  describe('electronFuses', () => {
    let fuses: Record<string, unknown>;

    beforeAll(() => {
      fuses = config['electronFuses'] as Record<string, unknown>;
    });

    it('has an electronFuses block', () => {
      expect(fuses).toBeDefined();
      expect(typeof fuses).toBe('object');
    });

    it('keeps RunAsNode enabled (CLI dependency)', () => {
      expect(fuses['runAsNode']).toBe(true);
    });

    it('disables cookie encryption (no cookies in app; avoids keychain prompt)', () => {
      expect(fuses['enableCookieEncryption']).toBe(false);
    });

    it('disables NODE_OPTIONS environment variable injection', () => {
      expect(fuses['enableNodeOptionsEnvironmentVariable']).toBe(false);
    });

    it('disables Node.js CLI inspect arguments (prevents --inspect RCE vector)', () => {
      expect(fuses['enableNodeCliInspectArguments']).toBe(false);
    });

    it('enables embedded ASAR integrity validation', () => {
      expect(fuses['enableEmbeddedAsarIntegrityValidation']).toBe(true);
    });

    it('enforces loading app only from ASAR', () => {
      expect(fuses['onlyLoadAppFromAsar']).toBe(true);
    });

    it('does not load browser-process-specific V8 snapshot', () => {
      expect(fuses['loadBrowserProcessSpecificV8Snapshot']).toBe(false);
    });

    it('enables file:// protocol privileges (required for ASAR-backed loadFile())', () => {
      // Must be true: Electron's ASAR-aware file:// handler is part of the "extra
      // privileges". Setting false falls back to Chromium's standard handler which
      // can't read from .asar archives — ERR_FILE_NOT_FOUND for every loadFile().
      expect(fuses['grantFileProtocolExtraPrivileges']).toBe(true);
    });

    it('does not set wasmTrapHandlers (not configurable in electron-builder 26.x, defaults to enabled)', () => {
      // wasmTrapHandlers is not a recognized option in electron-builder 26.x schema.
      // The fuse is enabled by default; we assert it is absent from the config
      // rather than explicitly set, to keep the build valid.
      expect(fuses['wasmTrapHandlers']).toBeUndefined();
    });
  });
});
