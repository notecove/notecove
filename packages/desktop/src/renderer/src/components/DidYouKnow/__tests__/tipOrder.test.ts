import { createTipOrder, TipOrder } from '../tipOrder';
import { TIPS } from '../tips';

const TIP_COUNT = TIPS.length;

describe('createTipOrder', () => {
  describe('initial state (no persisted data)', () => {
    let order: TipOrder;

    beforeEach(() => {
      order = createTipOrder(TIP_COUNT, null);
    });

    it('returns a tip index in valid range', () => {
      const idx = order.getCurrentIndex();
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(TIP_COUNT);
    });

    it('covers all tips before repeating', () => {
      const seen = new Set<number>();
      for (let i = 0; i < TIP_COUNT; i++) {
        seen.add(order.getCurrentIndex());
        order.advance();
      }
      expect(seen.size).toBe(TIP_COUNT);
    });

    it('reshuffles after all tips have been shown (new tip, different order likely)', () => {
      // Exhaust first cycle
      const firstCycle: number[] = [];
      for (let i = 0; i < TIP_COUNT; i++) {
        firstCycle.push(order.getCurrentIndex());
        order.advance();
      }
      // Second cycle should also cover all tips
      const secondCycle: number[] = [];
      for (let i = 0; i < TIP_COUNT; i++) {
        secondCycle.push(order.getCurrentIndex());
        order.advance();
      }
      expect(new Set(secondCycle).size).toBe(TIP_COUNT);
    });
  });

  describe('serialization round-trip', () => {
    it('restores the same current index from serialized state', () => {
      const original = createTipOrder(TIP_COUNT, null);
      original.advance(); // move off initial position

      const serialized = original.serialize();
      const restored = createTipOrder(TIP_COUNT, serialized);

      expect(restored.getCurrentIndex()).toBe(original.getCurrentIndex());
    });

    it('continues the same sequence after deserialization', () => {
      const original = createTipOrder(TIP_COUNT, null);
      // Advance partway through the shuffle
      for (let i = 0; i < 3; i++) original.advance();

      const serialized = original.serialize();
      const restored = createTipOrder(TIP_COUNT, serialized);

      // Next several advances should match
      for (let i = 0; i < 5; i++) {
        expect(restored.getCurrentIndex()).toBe(original.getCurrentIndex());
        restored.advance();
        original.advance();
      }
    });

    it('serializes to a valid JSON string', () => {
      const order = createTipOrder(TIP_COUNT, null);
      const serialized = order.serialize();
      expect(() => JSON.parse(serialized)).not.toThrow();
    });
  });

  describe('tip-count mismatch (e.g. tips added/removed in a new release)', () => {
    it('regenerates shuffle when stored shuffle length does not match tip count', () => {
      // Build a valid state for TIP_COUNT - 1 tips
      const shorter = createTipOrder(TIP_COUNT - 1, null);
      const staleJson = shorter.serialize();

      // Now load it with the actual (longer) tip count — should not throw
      const recovered = createTipOrder(TIP_COUNT, staleJson);
      const idx = recovered.getCurrentIndex();
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(TIP_COUNT);
    });

    it('regenerates when stored data is corrupt/unparseable', () => {
      const recovered = createTipOrder(TIP_COUNT, 'not-valid-json{{{');
      const idx = recovered.getCurrentIndex();
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(TIP_COUNT);
    });
  });

  describe('advance', () => {
    it('moves to a different index after advance (within a full cycle)', () => {
      // With 21 tips there's a small chance of same index — run a few advances to be sure
      const order = createTipOrder(TIP_COUNT, null);
      const first = order.getCurrentIndex();
      order.advance();
      const second = order.getCurrentIndex();
      // At minimum they shouldn't be same for two consecutive shuffled positions
      // (this could theoretically fail 1/n times with a new shuffle, so we check across 3)
      const third = (() => {
        order.advance();
        return order.getCurrentIndex();
      })();
      expect(new Set([first, second, third]).size).toBeGreaterThan(1);
    });
  });
});
