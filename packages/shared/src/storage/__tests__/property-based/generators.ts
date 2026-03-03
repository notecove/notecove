/**
 * fast-check arbitraries for generating random Yjs operations.
 *
 * Used by property-based tests to verify CRDT merge properties
 * (commutativity, associativity, idempotency) and storage layer invariants.
 */

import fc from 'fast-check';

// ── Y.Map operation types ──────────────────────────────────────────────

export interface YMapSetOp {
  type: 'map-set';
  key: string;
  value: string | number | boolean;
}

export interface YMapDeleteOp {
  type: 'map-delete';
  key: string;
}

export type YMapOp = YMapSetOp | YMapDeleteOp;

// ── Y.Text operation types ─────────────────────────────────────────────

export interface YTextInsertOp {
  type: 'text-insert';
  index: number; // will be clamped to text length
  content: string;
}

export interface YTextDeleteOp {
  type: 'text-delete';
  index: number; // will be clamped to text length
  length: number; // will be clamped to remaining length
}

export type YTextOp = YTextInsertOp | YTextDeleteOp;

export type YOp = YMapOp | YTextOp;

// ── Key pool (small set to increase collision probability) ─────────────

const MAP_KEYS = ['title', 'folder', 'color', 'priority', 'status', 'tags', 'archived', 'pinned'];

// ── Arbitraries ────────────────────────────────────────────────────────

/** Generate a random Y.Map set operation */
export const arbMapSetOp: fc.Arbitrary<YMapSetOp> = fc.record({
  type: fc.constant('map-set' as const),
  key: fc.constantFrom(...MAP_KEYS),
  value: fc.oneof(
    fc.string({ minLength: 0, maxLength: 20 }),
    fc.integer({ min: -1000, max: 1000 }),
    fc.boolean()
  ),
});

/** Generate a random Y.Map delete operation */
export const arbMapDeleteOp: fc.Arbitrary<YMapDeleteOp> = fc.record({
  type: fc.constant('map-delete' as const),
  key: fc.constantFrom(...MAP_KEYS),
});

/** Generate a random Y.Map operation */
export const arbMapOp: fc.Arbitrary<YMapOp> = fc.oneof(
  { weight: 3, arbitrary: arbMapSetOp },
  { weight: 1, arbitrary: arbMapDeleteOp }
);

/** Generate a random Y.Text insert operation */
export const arbTextInsertOp: fc.Arbitrary<YTextInsertOp> = fc.record({
  type: fc.constant('text-insert' as const),
  index: fc.nat({ max: 100 }),
  content: fc.string({ minLength: 1, maxLength: 10 }),
});

/** Generate a random Y.Text delete operation */
export const arbTextDeleteOp: fc.Arbitrary<YTextDeleteOp> = fc.record({
  type: fc.constant('text-delete' as const),
  index: fc.nat({ max: 100 }),
  length: fc.integer({ min: 1, max: 10 }),
});

/** Generate a random Y.Text operation */
export const arbTextOp: fc.Arbitrary<YTextOp> = fc.oneof(
  { weight: 2, arbitrary: arbTextInsertOp },
  { weight: 1, arbitrary: arbTextDeleteOp }
);

/** Generate a mixed sequence of Y.Map and Y.Text operations */
export const arbOpSequence: fc.Arbitrary<YOp[]> = fc.array(fc.oneof(arbMapOp, arbTextOp), {
  minLength: 1,
  maxLength: 20,
});

/** Generate a sequence of Y.Map-only operations */
export const arbMapOpSequence: fc.Arbitrary<YMapOp[]> = fc.array(arbMapOp, {
  minLength: 1,
  maxLength: 20,
});

/** Generate a sequence of Y.Text-only operations */
export const arbTextOpSequence: fc.Arbitrary<YTextOp[]> = fc.array(arbTextOp, {
  minLength: 1,
  maxLength: 20,
});
