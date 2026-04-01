'use strict';

const { readFileSync, existsSync } = require('fs');
const { join } = require('path');

const RENOVATE_CONFIG_PATH = join(__dirname, '..', '..', 'renovate.json');

describe('renovate.json', () => {
  it('exists at repo root', () => {
    expect(existsSync(RENOVATE_CONFIG_PATH)).toBe(true);
  });

  describe('security settings', () => {
    let config;

    beforeAll(() => {
      const raw = readFileSync(RENOVATE_CONFIG_PATH, 'utf8');
      config = JSON.parse(raw);
    });

    it('enforces minimumReleaseAge of 7 days', () => {
      expect(config.minimumReleaseAge).toBe('7 days');
    });

    it('uses local platform (no GitHub PR creation)', () => {
      expect(config.platform).toBe('local');
    });
  });
});
