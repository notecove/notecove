/**
 * Tests for floating-popup utility
 */

import { computePosition, shift } from '@floating-ui/dom';
import { createFloatingPopup } from '../floating-popup';

// Flush all pending microtasks and macrotasks
const flushPromises = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// Capture ResizeObserver callback so tests can trigger it manually
type ResizeObserverCallback = (entries: ResizeObserverEntry[], observer: ResizeObserver) => void;
let capturedResizeCallback: ResizeObserverCallback | null = null;
const mockObserve = jest.fn();
const mockDisconnect = jest.fn();

class MockResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    capturedResizeCallback = callback;
  }
  observe = mockObserve;
  disconnect = mockDisconnect;
}

beforeAll(() => {
  global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  jest.clearAllMocks();
  capturedResizeCallback = null;
});

const makeReferenceRect = (): DOMRect =>
  ({
    x: 100,
    y: 100,
    top: 100,
    left: 100,
    bottom: 120,
    right: 200,
    width: 100,
    height: 20,
    toJSON: () => ({}),
  }) as DOMRect;

describe('createFloatingPopup', () => {
  it('repositions popup when wrapper content is resized (ResizeObserver fires)', async () => {
    const content = document.createElement('div');
    const popup = createFloatingPopup({
      getReferenceClientRect: makeReferenceRect,
      content,
    });

    // Allow initial position computation to complete
    await flushPromises();

    const callCountAfterShow = (computePosition as jest.Mock).mock.calls.length;
    expect(callCountAfterShow).toBeGreaterThanOrEqual(1);

    // Simulate React (or any async code) rendering content into the popup,
    // which triggers ResizeObserver
    expect(capturedResizeCallback).not.toBeNull();
    capturedResizeCallback!([], {} as ResizeObserver);

    // Allow repositioning to complete
    await flushPromises();

    expect((computePosition as jest.Mock).mock.calls.length).toBeGreaterThan(callCountAfterShow);

    popup.destroy();
  });

  it('disconnects ResizeObserver when popup is destroyed', async () => {
    const content = document.createElement('div');
    const popup = createFloatingPopup({
      getReferenceClientRect: makeReferenceRect,
      content,
    });

    popup.destroy();

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('passes strategy: fixed to computePosition to match position: fixed wrapper', async () => {
    const content = document.createElement('div');
    const popup = createFloatingPopup({
      getReferenceClientRect: makeReferenceRect,
      content,
    });

    await flushPromises();

    // computePosition should be called with strategy: 'fixed' since the wrapper
    // uses position: fixed. Without this, @floating-ui/dom defaults to 'absolute'
    // which causes incorrect overflow detection when body has overflow: hidden.
    const lastCall = (computePosition as jest.Mock).mock.calls[0];
    const options = lastCall[2]; // third argument is the options object
    expect(options.strategy).toBe('fixed');

    popup.destroy();
  });

  it('configures shift() with crossAxis: true to prevent horizontal overflow', () => {
    const content = document.createElement('div');
    const popup = createFloatingPopup({
      getReferenceClientRect: makeReferenceRect,
      content,
    });

    // shift() should be called with crossAxis: true so the popup shifts
    // horizontally when near viewport edges, not just vertically
    expect(shift).toHaveBeenCalledWith(expect.objectContaining({ crossAxis: true }));

    popup.destroy();
  });

  it('observes the wrapper element on creation', () => {
    const content = document.createElement('div');
    const popup = createFloatingPopup({
      getReferenceClientRect: makeReferenceRect,
      content,
    });

    expect(mockObserve).toHaveBeenCalledTimes(1);

    popup.destroy();
  });
});
