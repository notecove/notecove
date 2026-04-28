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
