/**
 * Vector Clock Utilities Tests
 */

import {
  incrementVectorClock,
  mergeVectorClocks,
  compareVectorClocks,
  isNewerOrConcurrent,
  serializeVectorClock,
  deserializeVectorClock,
  toSimpleVectorClock,
  type VectorClock,
} from '../vector-clock.js';
import type { VectorClock as StorageVectorClock } from '../../storage/storage-types.js';

describe('Vector Clock Utilities', () => {
  describe('incrementVectorClock', () => {
    it('should increment existing instance sequence', () => {
      const vc: VectorClock = { 'desktop-1': 10 };
      const result = incrementVectorClock(vc, 'desktop-1');

      expect(result).toEqual({ 'desktop-1': 11 });
    });

    it('should initialize new instance at sequence 1', () => {
      const vc: VectorClock = { 'desktop-1': 10 };
      const result = incrementVectorClock(vc, 'desktop-2');

      expect(result).toEqual({ 'desktop-1': 10, 'desktop-2': 1 });
    });

    it('should handle empty vector clock', () => {
      const vc: VectorClock = {};
      const result = incrementVectorClock(vc, 'desktop-1');

      expect(result).toEqual({ 'desktop-1': 1 });
    });

    it('should not mutate original vector clock', () => {
      const vc: VectorClock = { 'desktop-1': 10 };
      const original = { ...vc };
      incrementVectorClock(vc, 'desktop-1');

      expect(vc).toEqual(original);
    });

    it('should handle multiple increments', () => {
      let vc: VectorClock = {};
      vc = incrementVectorClock(vc, 'desktop-1');
      vc = incrementVectorClock(vc, 'desktop-1');
      vc = incrementVectorClock(vc, 'desktop-1');

      expect(vc).toEqual({ 'desktop-1': 3 });
    });
  });

  describe('mergeVectorClocks', () => {
    it('should take maximum sequence for each instance', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 8, 'ios-1': 7, 'web-1': 3 };
      const result = mergeVectorClocks(vcA, vcB);

      expect(result).toEqual({
        'desktop-1': 10,
        'ios-1': 7,
        'web-1': 3,
      });
    });

    it('should handle non-overlapping instances', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'ios-1': 5 };
      const result = mergeVectorClocks(vcA, vcB);

      expect(result).toEqual({
        'desktop-1': 10,
        'ios-1': 5,
      });
    });

    it('should handle empty vector clocks', () => {
      const vcA: VectorClock = {};
      const vcB: VectorClock = { 'desktop-1': 10 };
      const result = mergeVectorClocks(vcA, vcB);

      expect(result).toEqual({ 'desktop-1': 10 });

      const result2 = mergeVectorClocks(vcB, {});
      expect(result2).toEqual({ 'desktop-1': 10 });
    });

    it('should not mutate original vector clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'ios-1': 5 };
      const originalA = { ...vcA };
      const originalB = { ...vcB };

      mergeVectorClocks(vcA, vcB);

      expect(vcA).toEqual(originalA);
      expect(vcB).toEqual(originalB);
    });

    it('should be commutative', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 8, 'web-1': 3 };

      const resultAB = mergeVectorClocks(vcA, vcB);
      const resultBA = mergeVectorClocks(vcB, vcA);

      expect(resultAB).toEqual(resultBA);
    });
  });

  describe('compareVectorClocks', () => {
    it('should return "equal" for identical clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };

      expect(compareVectorClocks(vcA, vcB)).toBe('equal');
    });

    it('should return "equal" for empty clocks', () => {
      expect(compareVectorClocks({}, {})).toBe('equal');
    });

    it('should return "before" when vcA < vcB', () => {
      const vcA: VectorClock = { 'desktop-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 10 };

      expect(compareVectorClocks(vcA, vcB)).toBe('before');
    });

    it('should return "before" when vcA has missing instances', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };

      expect(compareVectorClocks(vcA, vcB)).toBe('before');
    });

    it('should return "after" when vcA > vcB', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'desktop-1': 5 };

      expect(compareVectorClocks(vcA, vcB)).toBe('after');
    });

    it('should return "after" when vcB has missing instances', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 10 };

      expect(compareVectorClocks(vcA, vcB)).toBe('after');
    });

    it('should return "concurrent" for divergent clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 5, 'ios-1': 10 };

      expect(compareVectorClocks(vcA, vcB)).toBe('concurrent');
    });

    it('should return "concurrent" for non-overlapping clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'ios-1': 10 };

      expect(compareVectorClocks(vcA, vcB)).toBe('concurrent');
    });

    it('should handle missing sequences as 0', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 8 };

      // vcB['ios-1'] treated as 0, so vcB < vcA
      expect(compareVectorClocks(vcB, vcA)).toBe('before');
    });
  });

  describe('isNewerOrConcurrent', () => {
    it('should return true for newer vector clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 15 };
      const vcB: VectorClock = { 'desktop-1': 10 };

      expect(isNewerOrConcurrent(vcA, vcB)).toBe(true);
    });

    it('should return true for concurrent vector clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10, 'ios-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 5, 'ios-1': 10 };

      expect(isNewerOrConcurrent(vcA, vcB)).toBe(true);
    });

    it('should return true for equal vector clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 10 };
      const vcB: VectorClock = { 'desktop-1': 10 };

      expect(isNewerOrConcurrent(vcA, vcB)).toBe(true);
    });

    it('should return false for older vector clocks', () => {
      const vcA: VectorClock = { 'desktop-1': 5 };
      const vcB: VectorClock = { 'desktop-1': 10 };

      expect(isNewerOrConcurrent(vcA, vcB)).toBe(false);
    });

    describe('resurrection detection scenarios', () => {
      it('should detect resurrection after cross-SD move', () => {
        // Deletion happened at { "d1": 10 }
        const vcDel: VectorClock = { 'desktop-1': 10 };

        // Note was recreated (via cross-SD move) at { "d1": 15 }
        const vcRecreate: VectorClock = { 'desktop-1': 15 };

        // Should NOT delete (resurrection detected)
        expect(isNewerOrConcurrent(vcRecreate, vcDel)).toBe(true);
      });

      it('should detect old copy that should be deleted', () => {
        // Deletion happened at { "d1": 10 }
        const vcDel: VectorClock = { 'desktop-1': 10 };

        // Old copy at { "d1": 5 }
        const vcOld: VectorClock = { 'desktop-1': 5 };

        // Should delete (older than deletion)
        expect(isNewerOrConcurrent(vcOld, vcDel)).toBe(false);
      });

      it('should handle concurrent modification during deletion', () => {
        // Deletion happened at { "d1": 10 }
        const vcDel: VectorClock = { 'desktop-1': 10 };

        // Concurrent modification at { "d1": 10, "d2": 5 }
        const vcConcurrent: VectorClock = { 'desktop-1': 10, 'desktop-2': 5 };

        // Should NOT delete (concurrent, could be resurrection)
        expect(isNewerOrConcurrent(vcConcurrent, vcDel)).toBe(true);
      });
    });
  });

  describe('serializeVectorClock', () => {
    it('should serialize vector clock to JSON', () => {
      const vc: VectorClock = { 'desktop-1': 42, 'ios-1': 17 };
      const result = serializeVectorClock(vc);

      expect(result).toBe('{"desktop-1":42,"ios-1":17}');
    });

    it('should serialize empty vector clock', () => {
      const vc: VectorClock = {};
      const result = serializeVectorClock(vc);

      expect(result).toBe('{}');
    });

    it('should handle single instance', () => {
      const vc: VectorClock = { 'desktop-1': 100 };
      const result = serializeVectorClock(vc);

      expect(result).toBe('{"desktop-1":100}');
    });
  });

  describe('deserializeVectorClock', () => {
    it('should deserialize valid JSON', () => {
      const json = '{"desktop-1":42,"ios-1":17}';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({ 'desktop-1': 42, 'ios-1': 17 });
    });

    it('should deserialize empty JSON object', () => {
      const json = '{}';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({});
    });

    it('should return empty clock for invalid JSON', () => {
      const json = 'invalid';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({});
    });

    it('should return empty clock for non-object JSON', () => {
      const json = '["desktop-1", 42]';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({});
    });

    it('should return empty clock for null', () => {
      const json = 'null';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({});
    });

    it('should return empty clock for JSON with non-number values', () => {
      const json = '{"desktop-1":"42"}';
      const result = deserializeVectorClock(json);

      expect(result).toEqual({});
    });

    it('should round-trip serialize/deserialize', () => {
      const original: VectorClock = { 'desktop-1': 42, 'ios-1': 17, 'web-1': 99 };
      const serialized = serializeVectorClock(original);
      const deserialized = deserializeVectorClock(serialized);

      expect(deserialized).toEqual(original);
    });
  });

  describe('toSimpleVectorClock', () => {
    it('projects sequence numbers out of the rich storage vector clock', () => {
      const rich: StorageVectorClock = {
        'desktop-1': { sequence: 42, offset: 1000, file: 'log-0001.jsonl' },
        'ios-1': { sequence: 17, offset: 500, file: 'log-0002.jsonl' },
      };

      expect(toSimpleVectorClock(rich)).toEqual({
        'desktop-1': 42,
        'ios-1': 17,
      });
    });

    it('returns an empty clock for an empty storage vector clock', () => {
      expect(toSimpleVectorClock({})).toEqual({});
    });

    it('ignores offset and file, keeping only sequence', () => {
      const rich: StorageVectorClock = {
        'desktop-1': { sequence: 1, offset: 999999, file: 'irrelevant.jsonl' },
      };

      expect(toSimpleVectorClock(rich)).toEqual({ 'desktop-1': 1 });
    });
  });
});
