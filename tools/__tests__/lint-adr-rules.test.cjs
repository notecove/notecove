/**
 * Tests for ADR enforcement lint rules
 *
 * Each rule is tested with synthetic code snippets:
 * - Violation cases (should be flagged)
 * - Clean cases (should pass)
 * - Suppression comments (should be ignored)
 */

const { execSync } = require('child_process');
const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require('fs');
const { join } = require('path');
const { tmpdir } = require('os');

const LINT_SCRIPT = join(__dirname, '..', 'lint-adr-rules.js');

/**
 * Helper: create a temp directory tree with files and run the lint script.
 * @param {Record<string, string>} files - path → content mapping (relative to temp root)
 * @returns {{ code: number, stdout: string, stderr: string }}
 */
function runLint(files) {
  const root = mkdtempSync(join(tmpdir(), 'adr-lint-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const absPath = join(root, relPath);
      mkdirSync(join(absPath, '..'), { recursive: true });
      writeFileSync(absPath, content);
    }
    try {
      const stdout = execSync(`node ${LINT_SCRIPT} ${root}`, {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { code: 0, stdout, stderr: '' };
    } catch (error) {
      return {
        code: error.status,
        stdout: error.stdout || '',
        stderr: error.stderr || '',
      };
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// ── Rule 1: Fragment Name ──────────────────────────────────────────────

describe('Rule: fragment-name', () => {
  it('flags getXmlFragment with non-content name', () => {
    const result = runLint({
      'packages/shared/src/storage/foo.ts': `
        const fragment = doc.getXmlFragment('default');
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('fragment-name');
    expect(result.stdout).toContain("'default'");
  });

  it('allows getXmlFragment with content name', () => {
    const result = runLint({
      'packages/shared/src/storage/foo.ts': `
        const fragment = doc.getXmlFragment('content');
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows non-content fragment names in test files', () => {
    const result = runLint({
      'packages/shared/src/__tests__/foo.test.ts': `
        const fragment = doc.getXmlFragment('test-fragment');
      `,
    });
    expect(result.code).toBe(0);
  });

  it('is suppressed by inline comment', () => {
    const result = runLint({
      'packages/shared/src/storage/foo.ts': `
        const fragment = doc.getXmlFragment('default'); // adr-lint-ignore: fragment-name
      `,
    });
    expect(result.code).toBe(0);
  });
});

// ── Rule 2: ClientID Reuse ─────────────────────────────────────────────

describe('Rule: no-client-id', () => {
  it('flags new Y.Doc with clientID option', () => {
    const result = runLint({
      'packages/shared/src/crdt/foo.ts': `
        const doc = new Y.Doc({ clientID: 12345 });
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('no-client-id');
  });

  it('flags clientID even with other options', () => {
    const result = runLint({
      'packages/shared/src/crdt/foo.ts': `
        const doc = new Y.Doc({ guid: 'test', clientID: myId });
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('no-client-id');
  });

  it('allows new Y.Doc with only guid', () => {
    const result = runLint({
      'packages/shared/src/crdt/foo.ts': `
        const doc = new Y.Doc({ guid: 'my-note' });
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows new Y.Doc with no options', () => {
    const result = runLint({
      'packages/shared/src/crdt/foo.ts': `
        const doc = new Y.Doc();
      `,
    });
    expect(result.code).toBe(0);
  });
});

// ── Rule 3: Y.applyUpdate Origin ──────────────────────────────────────

describe('Rule: apply-update-origin', () => {
  it('flags Y.applyUpdate without origin in crdt/ directory', () => {
    const result = runLint({
      'packages/shared/src/crdt/note-doc.ts': `
        Y.applyUpdate(this.doc, update);
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('apply-update-origin');
  });

  it('flags Y.applyUpdate without origin in ios-editor/ directory', () => {
    const result = runLint({
      'packages/shared/src/ios-editor/editor.ts': `
        Y.applyUpdate(ydoc, bytes);
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('apply-update-origin');
  });

  it('allows Y.applyUpdate with origin in crdt/ directory', () => {
    const result = runLint({
      'packages/shared/src/crdt/note-doc.ts': `
        Y.applyUpdate(this.doc, update, origin);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows Y.applyUpdate without origin in storage/ directory', () => {
    const result = runLint({
      'packages/shared/src/storage/note-storage-manager.ts': `
        Y.applyUpdate(doc, snapshot.documentState);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows Y.applyUpdate without origin in test files', () => {
    const result = runLint({
      'packages/shared/src/crdt/__tests__/note-doc.test.ts': `
        Y.applyUpdate(doc, update);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('is suppressed by inline comment', () => {
    const result = runLint({
      'packages/shared/src/crdt/note-doc.ts': `
        Y.applyUpdate(this.doc, update); // adr-lint-ignore: apply-update-origin
      `,
    });
    expect(result.code).toBe(0);
  });
});

// ── Rule 4: applyLogFileWithTracking ──────────────────────────────────

describe('Rule: use-tracking-log-apply', () => {
  it('flags applyLogFile without WithTracking in sync code', () => {
    const result = runLint({
      'packages/shared/src/ios-bridge/sync-handler.ts': `
        import { applyLogFile } from '../note-operations.js';
        const count = applyLogFile(noteId, data);
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('use-tracking-log-apply');
  });

  it('allows applyLogFileWithTracking', () => {
    const result = runLint({
      'packages/shared/src/ios-bridge/sync-handler.ts': `
        import { applyLogFileWithTracking } from '../note-operations.js';
        const count = applyLogFileWithTracking(noteId, data, filename);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows applyLogFile in function definition (export)', () => {
    const result = runLint({
      'packages/shared/src/ios-bridge/note-operations.ts': `
        export function applyLogFile(noteId: string, logFileBase64: string): number {
          return 0;
        }
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows applyLogFile in test files', () => {
    const result = runLint({
      'packages/shared/src/__tests__/sync.test.ts': `
        const count = applyLogFile(noteId, data);
      `,
    });
    expect(result.code).toBe(0);
  });
});

// ── Rule 5: IPC Namespace ─────────────────────────────────────────────

describe('Rule: ipc-namespace', () => {
  it('flags ipcRenderer.invoke outside preload/', () => {
    const result = runLint({
      'packages/desktop/src/renderer/hooks/useNote.ts': `
        import { ipcRenderer } from 'electron';
        const note = await ipcRenderer.invoke('note:load', id);
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('ipc-namespace');
  });

  it('flags ipcRenderer.send outside preload/', () => {
    const result = runLint({
      'packages/desktop/src/renderer/hooks/useNote.ts': `
        import { ipcRenderer } from 'electron';
        ipcRenderer.send('note:update', id, data);
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('ipc-namespace');
  });

  it('allows ipcRenderer.invoke in preload/', () => {
    const result = runLint({
      'packages/desktop/src/preload/api/note-api.ts': `
        const note = await ipcRenderer.invoke('note:load', id);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('allows ipcRenderer.on in preload/', () => {
    const result = runLint({
      'packages/desktop/src/preload/api/note-api.ts': `
        ipcRenderer.on('note:updated', listener);
      `,
    });
    expect(result.code).toBe(0);
  });
});

// ── Multiple rules / edge cases ───────────────────────────────────────

describe('Multiple rules', () => {
  it('reports violations from multiple rules', () => {
    const result = runLint({
      'packages/shared/src/crdt/bad.ts': `
        const doc = new Y.Doc({ clientID: 1 });
        const frag = doc.getXmlFragment('default');
        Y.applyUpdate(doc, update);
      `,
    });
    expect(result.code).toBe(1);
    // Should have all three violations
    expect(result.stdout).toContain('no-client-id');
    expect(result.stdout).toContain('fragment-name');
    expect(result.stdout).toContain('apply-update-origin');
  });

  it('clean codebase passes all rules', () => {
    const result = runLint({
      'packages/shared/src/crdt/good.ts': `
        const doc = new Y.Doc({ guid: 'note-1' });
        const frag = doc.getXmlFragment('content');
        Y.applyUpdate(doc, update, 'remote');
      `,
      'packages/desktop/src/preload/api/note-api.ts': `
        const note = await ipcRenderer.invoke('note:load', id);
      `,
    });
    expect(result.code).toBe(0);
  });

  it('ignores non-TypeScript files', () => {
    const result = runLint({
      'packages/shared/src/crdt/readme.md': `
        Example: doc.getXmlFragment('default')
      `,
    });
    expect(result.code).toBe(0);
  });
});
