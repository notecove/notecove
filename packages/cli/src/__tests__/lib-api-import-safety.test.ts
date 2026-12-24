/**
 * `src/lib-api.ts` is the non-executing library entry point desktop imports in-process
 * (via the `@notecove/cli/lib` exports subpath) to drive remote CLI/headless installs
 * without shelling out. Unlike `src/index.ts`, it must never run `program.parseAsync()`
 * or otherwise touch `process.exit`/stdout/stderr on import — desktop's Electron main
 * process importing it must be side-effect-free.
 *
 * This spawns a real subprocess to import it, rather than importing it in-process, so
 * that a regression which pulls in `index.ts` (which calls `process.exit` and prints
 * Commander usage text when given no argv — see the sibling probe in conversation
 * history) fails this test observably instead of exiting the whole Jest run.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const tsxPackageJson = require('tsx/package.json') as { bin: string };
const TSX_CLI = path.join(path.dirname(require.resolve('tsx/package.json')), tsxPackageJson.bin);
const LIB_API_PATH = path.resolve(__dirname, '../lib-api.ts');

describe('lib-api import safety', () => {
  it('imports cleanly with no process.exit and no CLI usage/error output', () => {
    const scriptPath = path.join(
      os.tmpdir(),
      `lib-api-import-probe-${process.pid}-${Date.now()}.mts`
    );
    fs.writeFileSync(
      scriptPath,
      [
        `import { installCliOnRemote, installHeadlessOnRemote, ensureRemoteProfileExists, CLI_VERSION } from ${JSON.stringify(pathToFileURL(LIB_API_PATH).href)};`,
        `if (typeof installCliOnRemote !== 'function') throw new Error('installCliOnRemote missing');`,
        `if (typeof installHeadlessOnRemote !== 'function') throw new Error('installHeadlessOnRemote missing');`,
        `if (typeof ensureRemoteProfileExists !== 'function') throw new Error('ensureRemoteProfileExists missing');`,
        `if (typeof CLI_VERSION !== 'string' || CLI_VERSION.length === 0) throw new Error('CLI_VERSION missing');`,
        `console.log('IMPORT_OK');`,
      ].join('\n')
    );

    try {
      const result = spawnSync(process.execPath, [TSX_CLI, scriptPath], {
        encoding: 'utf-8',
        timeout: 20000,
      });

      expect(result.stderr).toBe('');
      expect(result.stdout).toBe('IMPORT_OK\n');
      expect(result.status).toBe(0);
    } finally {
      fs.rmSync(scriptPath, { force: true });
    }
  }, 20000);
});
