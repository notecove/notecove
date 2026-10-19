/**
 * Tests for the startup dialog about a missing or migrated storage directory (GH #42)
 */

import { buildSdProblemDialog, promptSdProblem } from '../sd-problem-dialog';

const sd = { id: 'a', name: 'Work', path: '/vol/Work' };

describe('buildSdProblemDialog', () => {
  it('names the SD and its current path', () => {
    const d = buildSdProblemDialog({ sd, kind: 'missing', encryptedSibling: null });
    expect(d.message).toContain('Work');
    expect(d.detail).toContain('/vol/Work');
  });

  it('without an encrypted copy offers only Remove and Skip, defaulting to Skip', () => {
    const d = buildSdProblemDialog({ sd, kind: 'missing', encryptedSibling: null });
    expect(d.choices).toEqual(['remove', 'skip']);
    expect(d.choices[d.defaultId]).toBe('skip');
    expect(d.choices[d.cancelId]).toBe('skip');
  });

  it('with an encrypted copy offers it first, shows its path, and defaults to it', () => {
    const d = buildSdProblemDialog({
      sd,
      kind: 'frozen',
      encryptedSibling: '/vol/Work (encrypted)',
    });
    expect(d.choices).toEqual(['use-encrypted', 'remove', 'skip']);
    expect(d.buttons[0]).toContain('Work (encrypted)');
    expect(d.detail).toContain('/vol/Work (encrypted)');
    expect(d.choices[d.defaultId]).toBe('use-encrypted');
  });

  it('never defaults to Remove', () => {
    for (const encryptedSibling of [null, '/vol/Work (encrypted)']) {
      for (const kind of ['missing', 'frozen'] as const) {
        const d = buildSdProblemDialog({ sd, kind, encryptedSibling });
        expect(d.choices[d.defaultId]).not.toBe('remove');
      }
    }
  });

  it('explains a frozen SD as converted and read-only', () => {
    const d = buildSdProblemDialog({ sd, kind: 'frozen', encryptedSibling: null });
    expect(d.message.toLowerCase()).toContain('read-only');
  });
});

describe('promptSdProblem', () => {
  const info = { sd, kind: 'missing' as const, encryptedSibling: '/vol/Work (encrypted)' };

  it('maps the clicked button to its choice', async () => {
    const show = jest.fn().mockResolvedValue({ response: 1 });
    expect(await promptSdProblem(info, show)).toBe('remove');
  });

  it('treats a closed dialog as skip', async () => {
    const show = jest.fn().mockResolvedValue({ response: 99 });
    expect(await promptSdProblem(info, show)).toBe('skip');
  });
});
