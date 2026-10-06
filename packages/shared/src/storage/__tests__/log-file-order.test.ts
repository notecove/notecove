import { isLogFileCoveredByClock, parseLogFileTimestamp } from '../log-file-order.js';

describe('parseLogFileTimestamp', () => {
  it.each([
    ['profile.inst.1234.crdtlog', 1234],
    ['profile.inst.1234.crdtlog.zst', 1234],
    ['profile_inst_1234.crdtlog', 1234],
    ['inst_1234.crdtlog', 1234],
  ])('parses %s', (name, ts) => {
    expect(parseLogFileTimestamp(name)).toBe(ts);
  });

  it('returns null for names without a timestamp', () => {
    expect(parseLogFileTimestamp('notes.txt')).toBeNull();
  });
});

describe('isLogFileCoveredByClock', () => {
  it('is covered when older than the clock file', () => {
    expect(isLogFileCoveredByClock('p.i.100.crdtlog', 'p.i.200.crdtlog')).toBe(true);
  });

  it('is not covered when newer than the clock file', () => {
    expect(isLogFileCoveredByClock('p.i.300.crdtlog', 'p.i.200.crdtlog')).toBe(false);
  });

  it('orders by timestamp, not by profile id prefix', () => {
    // "aaa" sorts below "zzz" lexically, but the file is newer
    expect(isLogFileCoveredByClock('aaa.i.300.crdtlog', 'zzz.i.200.crdtlog')).toBe(false);
    expect(isLogFileCoveredByClock('zzz.i.100.crdtlog', 'aaa.i.200.crdtlog')).toBe(true);
  });

  it('compares timestamps numerically, not as strings', () => {
    expect(isLogFileCoveredByClock('p.i.9.crdtlog', 'p.i.10.crdtlog')).toBe(true);
    expect(isLogFileCoveredByClock('p.i.10.crdtlog', 'p.i.9.crdtlog')).toBe(false);
  });

  it('uses the file name as a tiebreak for equal timestamps', () => {
    expect(isLogFileCoveredByClock('a.i.100.crdtlog', 'b.i.100.crdtlog')).toBe(true);
    expect(isLogFileCoveredByClock('b.i.100.crdtlog', 'a.i.100.crdtlog')).toBe(false);
  });

  it('does not skip when a timestamp cannot be parsed', () => {
    expect(isLogFileCoveredByClock('weird.crdtlog', 'p.i.200.crdtlog')).toBe(false);
    expect(isLogFileCoveredByClock('p.i.100.crdtlog', 'weird')).toBe(false);
  });
});
