/**
 * Tests for SD loading helper: getLoadedSDs
 *
 * Verifies that dev SDs skipped during prod-build registration are correctly
 * excluded from all subsequent initialization loops.
 */

import { getLoadedSDs } from '../sd-loading';

interface StorageDir {
  id: string;
  name: string;
  path: string;
}

const makeSD = (id: string): StorageDir => ({ id, name: `SD-${id}`, path: `/tmp/${id}` });

describe('getLoadedSDs', () => {
  it('returns all SDs when none were skipped', () => {
    const all = [makeSD('a'), makeSD('b'), makeSD('c')];
    const skipped = new Set<string>();
    expect(getLoadedSDs(all, skipped)).toEqual(all);
  });

  it('excludes SDs whose IDs are in the skipped set', () => {
    const sdA = makeSD('a');
    const sdB = makeSD('b');
    const sdC = makeSD('c');
    const all = [sdA, sdB, sdC];
    const skipped = new Set(['b']);
    expect(getLoadedSDs(all, skipped)).toEqual([sdA, sdC]);
  });

  it('excludes multiple skipped SDs', () => {
    const sdA = makeSD('a');
    const sdB = makeSD('b');
    const sdC = makeSD('c');
    const all = [sdA, sdB, sdC];
    const skipped = new Set(['a', 'c']);
    expect(getLoadedSDs(all, skipped)).toEqual([sdB]);
  });

  it('throws when all SDs were skipped', () => {
    const all = [makeSD('a'), makeSD('b')];
    const skipped = new Set(['a', 'b']);
    expect(() => getLoadedSDs(all, skipped)).toThrow('No production storage directories available');
  });

  it('throws when all SDs were skipped with helpful message', () => {
    const all = [makeSD('x')];
    const skipped = new Set(['x']);
    expect(() => getLoadedSDs(all, skipped)).toThrow('created by a development build');
  });

  describe('locked SDs', () => {
    it('excludes locked SDs from the loaded list', () => {
      const [a, b, c] = [makeSD('a'), makeSD('b'), makeSD('c')] as [
        StorageDir,
        StorageDir,
        StorageDir,
      ];
      expect(getLoadedSDs([a, b, c], new Set(), new Set(['b']))).toEqual([a, c]);
    });

    it('does not throw when every SD is locked (the unlock prompt comes first)', () => {
      const all = [makeSD('a'), makeSD('b')];
      expect(getLoadedSDs(all, new Set(), new Set(['a', 'b']))).toEqual([]);
    });

    it('does not throw when SDs are a mix of locked and dev-skipped', () => {
      const all = [makeSD('a'), makeSD('b')];
      expect(getLoadedSDs(all, new Set(['a']), new Set(['b']))).toEqual([]);
    });

    it('still throws when everything was skipped and nothing is locked', () => {
      const all = [makeSD('a')];
      expect(() => getLoadedSDs(all, new Set(['a']), new Set())).toThrow(
        'No production storage directories available'
      );
    });
  });
});
