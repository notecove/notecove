/**
 * Smoke tests for property-based test generators and helpers.
 * Validates that the arbitraries produce valid Yjs operations
 * and that the helper functions work correctly.
 */

import fc from 'fast-check';
import * as Y from 'yjs';
import {
  arbMapOp,
  arbTextOp,
  arbOpSequence,
  arbMapOpSequence,
  arbTextOpSequence,
} from './generators.js';
import {
  applyOps,
  createDocWithOps,
  extractObservableState,
  docsAreEqual,
  mergeUpdates,
  permutations,
  createMockFs,
  getNumRuns,
} from './test-helpers.js';

const numRuns = getNumRuns();

describe('Property-based test generators', () => {
  describe('arbMapOp', () => {
    it('generates valid map operations', () => {
      fc.assert(
        fc.property(arbMapOp, (op) => {
          expect(op.type).toMatch(/^map-(set|delete)$/);
          expect(typeof op.key).toBe('string');
          if (op.type === 'map-set') {
            expect(['string', 'number', 'boolean']).toContain(typeof op.value);
          }
        }),
        { numRuns }
      );
    });
  });

  describe('arbTextOp', () => {
    it('generates valid text operations', () => {
      fc.assert(
        fc.property(arbTextOp, (op) => {
          expect(op.type).toMatch(/^text-(insert|delete)$/);
          expect(typeof op.index).toBe('number');
          expect(op.index).toBeGreaterThanOrEqual(0);
          if (op.type === 'text-insert') {
            expect(typeof op.content).toBe('string');
            expect(op.content.length).toBeGreaterThanOrEqual(1);
          }
          if (op.type === 'text-delete') {
            expect(typeof op.length).toBe('number');
            expect(op.length).toBeGreaterThanOrEqual(1);
          }
        }),
        { numRuns }
      );
    });
  });

  describe('arbOpSequence', () => {
    it('generates non-empty arrays of valid operations', () => {
      fc.assert(
        fc.property(arbOpSequence, (ops) => {
          expect(ops.length).toBeGreaterThanOrEqual(1);
          expect(ops.length).toBeLessThanOrEqual(20);
          for (const op of ops) {
            expect(op.type).toMatch(/^(map|text)-(set|delete|insert)$/);
          }
        }),
        { numRuns }
      );
    });
  });
});

describe('Property-based test helpers', () => {
  describe('applyOps', () => {
    it('applies map operations without throwing', () => {
      fc.assert(
        fc.property(arbMapOpSequence, (ops) => {
          const doc = new Y.Doc();
          expect(() => applyOps(doc, ops)).not.toThrow();
          doc.destroy();
        }),
        { numRuns }
      );
    });

    it('applies text operations without throwing', () => {
      fc.assert(
        fc.property(arbTextOpSequence, (ops) => {
          const doc = new Y.Doc();
          expect(() => applyOps(doc, ops)).not.toThrow();
          doc.destroy();
        }),
        { numRuns }
      );
    });

    it('applies mixed operations without throwing', () => {
      fc.assert(
        fc.property(arbOpSequence, (ops) => {
          const doc = new Y.Doc();
          expect(() => applyOps(doc, ops)).not.toThrow();
          doc.destroy();
        }),
        { numRuns }
      );
    });
  });

  describe('createDocWithOps', () => {
    it('returns a doc and a non-empty update', () => {
      fc.assert(
        fc.property(arbOpSequence, (ops) => {
          const { doc, update } = createDocWithOps(ops);
          expect(doc).toBeInstanceOf(Y.Doc);
          expect(update).toBeInstanceOf(Uint8Array);
          expect(update.length).toBeGreaterThan(0);
          doc.destroy();
        }),
        { numRuns }
      );
    });
  });

  describe('extractObservableState', () => {
    it('returns map and text from a doc', () => {
      const doc = new Y.Doc();
      doc.getMap('metadata').set('title', 'hello');
      doc.getText('content').insert(0, 'world');
      const state = extractObservableState(doc);
      expect(state.map).toEqual({ title: 'hello' });
      expect(state.text).toBe('world');
      doc.destroy();
    });
  });

  describe('docsAreEqual', () => {
    it('returns true for docs with same state', () => {
      const { update } = createDocWithOps([
        { type: 'map-set', key: 'title', value: 'test' },
        { type: 'text-insert', index: 0, content: 'hello' },
      ]);
      const a = mergeUpdates([update]);
      const b = mergeUpdates([update]);
      expect(docsAreEqual(a, b)).toBe(true);
      a.destroy();
      b.destroy();
    });

    it('returns false for docs with different state', () => {
      const { update: u1 } = createDocWithOps([{ type: 'map-set', key: 'title', value: 'a' }]);
      const { update: u2 } = createDocWithOps([{ type: 'map-set', key: 'title', value: 'b' }]);
      const a = mergeUpdates([u1]);
      const b = mergeUpdates([u2]);
      expect(docsAreEqual(a, b)).toBe(false);
      a.destroy();
      b.destroy();
    });
  });

  describe('mergeUpdates', () => {
    it('produces a doc containing all updates', () => {
      const { update: u1 } = createDocWithOps([{ type: 'map-set', key: 'title', value: 'hello' }]);
      const { update: u2 } = createDocWithOps([{ type: 'map-set', key: 'color', value: 'red' }]);
      const merged = mergeUpdates([u1, u2]);
      const state = extractObservableState(merged);
      expect(state.map.title).toBe('hello');
      expect(state.map.color).toBe('red');
      merged.destroy();
    });
  });

  describe('permutations', () => {
    it('generates correct number of permutations', () => {
      expect(permutations([1, 2, 3])).toHaveLength(6);
      expect(permutations([1, 2, 3, 4])).toHaveLength(24);
    });

    it('generates empty result for empty input', () => {
      expect(permutations([])).toEqual([[]]);
    });

    it('generates single result for single element', () => {
      expect(permutations([1])).toEqual([[1]]);
    });
  });

  describe('createMockFs', () => {
    it('supports basic file operations', async () => {
      const fs = createMockFs();
      await fs.writeFile('/test.bin', new Uint8Array([1, 2, 3]));
      expect(await fs.exists('/test.bin')).toBe(true);
      const data = await fs.readFile('/test.bin');
      expect(data).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('supports append', async () => {
      const fs = createMockFs();
      await fs.appendFile('/log', new Uint8Array([1, 2]));
      await fs.appendFile('/log', new Uint8Array([3, 4]));
      const data = await fs.readFile('/log');
      expect(data).toEqual(new Uint8Array([1, 2, 3, 4]));
    });

    it('lists files in directory', async () => {
      const fs = createMockFs();
      await fs.writeFile('/dir/a.txt', new Uint8Array([1]));
      await fs.writeFile('/dir/b.txt', new Uint8Array([2]));
      await fs.writeFile('/other/c.txt', new Uint8Array([3]));
      const files = await fs.listFiles('/dir');
      expect(files).toEqual(['a.txt', 'b.txt']);
    });

    it('throws ENOENT for missing files', async () => {
      const fs = createMockFs();
      await expect(fs.readFile('/nope')).rejects.toThrow('ENOENT');
    });
  });

  describe('getNumRuns', () => {
    it('returns 100 by default', () => {
      const original = process.env.FAST_CHECK_NUM_RUNS;
      delete process.env.FAST_CHECK_NUM_RUNS;
      expect(getNumRuns()).toBe(100);
      if (original !== undefined) process.env.FAST_CHECK_NUM_RUNS = original;
    });
  });
});
