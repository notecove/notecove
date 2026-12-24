import { OpenedEventDebouncer } from '../opened-event-debouncer';

const FIVE_MIN_MS = 5 * 60 * 1000;

describe('OpenedEventDebouncer', () => {
  let debouncer: OpenedEventDebouncer;
  let now: number;

  beforeEach(() => {
    now = 1000000;
    debouncer = new OpenedEventDebouncer(() => now);
  });

  it('returns true for first open of an item', () => {
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(true);
  });

  it('returns false for second open of same item within 5 minutes', () => {
    debouncer.shouldEmit('note', 'note-1');
    now += FIVE_MIN_MS - 1;
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(false);
  });

  it('returns true for second open of same item after 5 minutes', () => {
    debouncer.shouldEmit('note', 'note-1');
    now += FIVE_MIN_MS;
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(true);
  });

  it('different items do not interfere with each other', () => {
    debouncer.shouldEmit('note', 'note-1');
    expect(debouncer.shouldEmit('note', 'note-2')).toBe(true);
    expect(debouncer.shouldEmit('task', 'note-1')).toBe(true);
  });

  it('updates the timestamp on each emit so window slides', () => {
    debouncer.shouldEmit('note', 'note-1'); // t=0
    now += FIVE_MIN_MS; // t=5m → allowed
    debouncer.shouldEmit('note', 'note-1'); // resets window
    now += FIVE_MIN_MS - 1; // t=10m-1ms → suppressed
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(false);
  });

  it('returns true on the boundary at exactly 5 minutes elapsed', () => {
    debouncer.shouldEmit('note', 'note-1');
    now += FIVE_MIN_MS;
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(true);
  });

  it('same item opened by cli and ui within 5 min → second call suppressed', () => {
    // CLI open at t=0
    expect(debouncer.shouldEmit('note', 'shared-note')).toBe(true);
    now += 1000; // 1s later
    // UI open at t=1s (still within window)
    expect(debouncer.shouldEmit('note', 'shared-note')).toBe(false);
  });

  it('clear() resets all state so every item emits again', () => {
    debouncer.shouldEmit('note', 'note-1');
    debouncer.shouldEmit('task', 'task-1');
    debouncer.clear();
    expect(debouncer.shouldEmit('note', 'note-1')).toBe(true);
    expect(debouncer.shouldEmit('task', 'task-1')).toBe(true);
  });
});
