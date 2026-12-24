/**
 * Enforces ADR/integration/event-naming-convention.md for note events.
 *
 * Renderer-bound IPC (broadcastToAll / safeBroadcast / webContents.send) must use
 * colon syntax (`note:title-updated`). Dot syntax (`note.modified`) is reserved for
 * the EventBus (emitLocalEvent / emitSyncEvent). A dot-syntax renderer channel is
 * overloaded across payload shapes, which is what made the breadcrumb title flip
 * to "Untitled" on pin toggles (GitHub issue #23).
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const SRC_ROOT = join(__dirname, '..', '..');

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
      out.push(full);
    }
  }
  return out;
}

const files = [join(SRC_ROOT, 'main'), join(SRC_ROOT, 'preload')].flatMap((d) =>
  collectSourceFiles(d)
);

describe('note IPC channel naming', () => {
  it('has no dot-syntax note.* renderer broadcasts', () => {
    const pattern = /(broadcastToAll|safeBroadcast|webContents\.send)\(\s*'note\.[a-zA-Z]+'/g;
    const offenders = files.flatMap((file) => {
      const matches = readFileSync(file, 'utf-8').match(pattern) ?? [];
      return matches.map((m) => `${file.replace(SRC_ROOT, 'src')}: ${m.replace(/\s+/g, ' ')}`);
    });
    expect(offenders).toEqual([]);
  });

  it('has no dot-syntax note.* preload listeners', () => {
    const pattern = /ipcRenderer\.(on|removeListener)\(\s*'note\.[a-zA-Z]+'/g;
    const offenders = files.flatMap((file) => {
      const matches = readFileSync(file, 'utf-8').match(pattern) ?? [];
      return matches.map((m) => `${file.replace(SRC_ROOT, 'src')}: ${m.replace(/\s+/g, ' ')}`);
    });
    expect(offenders).toEqual([]);
  });
});
