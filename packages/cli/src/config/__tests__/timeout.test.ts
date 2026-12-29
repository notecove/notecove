import {
  getEffectiveTimeoutMs,
  setExplicitTimeoutMs,
  resetExplicitTimeoutMs,
  DEFAULT_TIMEOUT_MS,
} from '../timeout';

describe('getEffectiveTimeoutMs', () => {
  const originalEnv = process.env.NOTECOVE_TIMEOUT;

  beforeEach(() => {
    resetExplicitTimeoutMs();
    delete process.env.NOTECOVE_TIMEOUT;
  });

  afterEach(() => {
    resetExplicitTimeoutMs();
    if (originalEnv === undefined) {
      delete process.env.NOTECOVE_TIMEOUT;
    } else {
      process.env.NOTECOVE_TIMEOUT = originalEnv;
    }
  });

  it('returns the default when nothing is configured', () => {
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('uses NOTECOVE_TIMEOUT when set and no explicit value is given', () => {
    process.env.NOTECOVE_TIMEOUT = '5000';
    expect(getEffectiveTimeoutMs()).toBe(5000);
  });

  it('falls back to the default when NOTECOVE_TIMEOUT is non-numeric', () => {
    process.env.NOTECOVE_TIMEOUT = 'not-a-number';
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('falls back to the default when NOTECOVE_TIMEOUT is empty', () => {
    process.env.NOTECOVE_TIMEOUT = '';
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });

  it("falls back to the default when NOTECOVE_TIMEOUT is zero (0 disables Node's socket timeout entirely, which would reopen gh#116)", () => {
    process.env.NOTECOVE_TIMEOUT = '0';
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('falls back to the default when NOTECOVE_TIMEOUT is negative', () => {
    process.env.NOTECOVE_TIMEOUT = '-100';
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('prefers an explicit value over NOTECOVE_TIMEOUT', () => {
    process.env.NOTECOVE_TIMEOUT = '5000';
    setExplicitTimeoutMs(9000);
    expect(getEffectiveTimeoutMs()).toBe(9000);
  });

  it('restores env/default precedence after resetExplicitTimeoutMs', () => {
    setExplicitTimeoutMs(9000);
    resetExplicitTimeoutMs();
    expect(getEffectiveTimeoutMs()).toBe(DEFAULT_TIMEOUT_MS);
  });
});
