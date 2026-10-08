/**
 * Test helper for suites that mock `fs/promises`: a stand-in for getSdFileSystem() that
 * delegates to the (mocked) `fs/promises`, so existing fs-level assertions keep working
 * now that SD I/O goes through the adapter.
 *
 * Usage (hoisted by jest):
 *   jest.mock('<path>/storage/sd-file-system', () => ({
 *     getSdFileSystem: () => require('<path>/__tests__/helpers/sd-fs-over-fs').sdFsOverFs(),
 *   }));
 */

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

import * as nodePath from 'path';

export function sdFsOverFs(): Record<string, unknown> {
  const fs = require('fs/promises');
  return {
    exists: async (p: string) => {
      try {
        await fs.access(p);
        return true;
      } catch {
        return false;
      }
    },
    mkdir: (p: string) => fs.mkdir(p, { recursive: true }),
    readFile: (p: string) => fs.readFile(p),
    writeFile: (p: string, d: Uint8Array) => fs.writeFile(p, d),
    appendFile: (p: string, d: Uint8Array) => fs.appendFile(p, d),
    deleteFile: (p: string) => fs.unlink(p),
    listFiles: (p: string) => fs.readdir(p),
    stat: (p: string) => fs.stat(p),
    rename: (a: string, b: string) => fs.rename(a, b),
    joinPath: (...segs: string[]) => nodePath.join(...segs),
    basename: (p: string) => nodePath.basename(p),
  };
}
