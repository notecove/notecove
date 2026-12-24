import { evaluateChatDeliveryGate } from '../chat-delivery-gate.js';

describe('evaluateChatDeliveryGate', () => {
  it('is delivered when the receiver dominates the embedded clock (caught up)', () => {
    const embedded = { 'desktop-1': 5 };
    const receiver = { 'desktop-1': 10 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('delivered');
  });

  it('is delivered when the receiver equals the embedded clock exactly', () => {
    const embedded = { 'desktop-1': 5, 'ios-1': 3 };
    const receiver = { 'desktop-1': 5, 'ios-1': 3 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('delivered');
  });

  it('is delivered when the receiver dominates across multiple instances', () => {
    const embedded = { 'desktop-1': 5, 'ios-1': 3 };
    const receiver = { 'desktop-1': 10, 'ios-1': 7 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('delivered');
  });

  it('is gated when the receiver is strictly behind the embedded clock', () => {
    const embedded = { 'desktop-1': 10 };
    const receiver = { 'desktop-1': 5 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('gated');
  });

  it('is gated when the receiver has not seen one of the embedded instances at all', () => {
    const embedded = { 'desktop-1': 5, 'ios-1': 3 };
    const receiver = { 'desktop-1': 5 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('gated');
  });

  it('is gated (conservative) when the clocks are concurrent/divergent', () => {
    const embedded = { 'desktop-1': 10, 'ios-1': 2 };
    const receiver = { 'desktop-1': 2, 'ios-1': 10 };
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('gated');
  });

  it('treats an empty receiver clock as behind any non-empty embedded clock', () => {
    const embedded = { 'desktop-1': 1 };
    const receiver = {};
    expect(evaluateChatDeliveryGate(receiver, embedded)).toBe('gated');
  });

  it('treats two empty clocks as delivered (nothing to catch up on)', () => {
    expect(evaluateChatDeliveryGate({}, {})).toBe('delivered');
  });
});
