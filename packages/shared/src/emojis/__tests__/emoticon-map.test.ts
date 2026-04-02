/**
 * Tests for the emoticon → emoji shortcode map
 */

import { EMOTICON_RULES } from '../emoticon-map';

describe('EMOTICON_RULES', () => {
  it('should be a non-empty array', () => {
    expect(Array.isArray(EMOTICON_RULES)).toBe(true);
    expect(EMOTICON_RULES.length).toBeGreaterThan(0);
  });

  it('each rule should have a pattern (RegExp) and shortcode (string)', () => {
    for (const rule of EMOTICON_RULES) {
      expect(rule.pattern).toBeInstanceOf(RegExp);
      expect(typeof rule.shortcode).toBe('string');
      expect(rule.shortcode.length).toBeGreaterThan(0);
    }
  });

  it('each shortcode should be a valid emoji shortcode format (no colons — stored bare)', () => {
    // Shortcodes are stored without surrounding colons in the map;
    // the extension wraps them as :shortcode:
    for (const rule of EMOTICON_RULES) {
      expect(rule.shortcode).not.toContain(':');
      expect(rule.shortcode).not.toMatch(/\s/);
    }
  });

  it('each pattern should be space-triggered (end with a literal space before $)', () => {
    for (const rule of EMOTICON_RULES) {
      expect(rule.pattern.source).toMatch(/ \$$/);
    }
  });

  describe('emoticon coverage', () => {
    function matchesEmoticon(emoticon: string): string | undefined {
      const text = emoticon + ' ';
      return EMOTICON_RULES.find((r) => r.pattern.test(text))?.shortcode;
    }

    it(':) maps to slightly_smiling_face', () => {
      expect(matchesEmoticon(':)')).toBe('slightly_smiling_face');
    });

    it(':-) maps to slightly_smiling_face', () => {
      expect(matchesEmoticon(':-)')).toBe('slightly_smiling_face');
    });

    it(':D maps to grinning', () => {
      expect(matchesEmoticon(':D')).toBe('grinning');
    });

    it(':-D maps to grinning', () => {
      expect(matchesEmoticon(':-D')).toBe('grinning');
    });

    it(':( maps to disappointed', () => {
      expect(matchesEmoticon(':(')).toBe('disappointed');
    });

    it(':-( maps to disappointed', () => {
      expect(matchesEmoticon(':-(')).toBe('disappointed');
    });

    it('D: maps to anguished', () => {
      expect(matchesEmoticon('D:')).toBe('anguished');
    });

    it(';) maps to wink', () => {
      expect(matchesEmoticon(';)')).toBe('wink');
    });

    it(';-) maps to wink', () => {
      expect(matchesEmoticon(';-)')).toBe('wink');
    });

    it(':P maps to face_with_tongue', () => {
      expect(matchesEmoticon(':P')).toBe('face_with_tongue');
    });

    it(':-P maps to face_with_tongue', () => {
      expect(matchesEmoticon(':-P')).toBe('face_with_tongue');
    });

    it(':/ maps to confused', () => {
      expect(matchesEmoticon(':/')).toBe('confused');
    });

    it(':-/ maps to confused', () => {
      expect(matchesEmoticon(':-/')).toBe('confused');
    });

    it('<3 maps to heart', () => {
      expect(matchesEmoticon('<3')).toBe('heart');
    });

    it('XD maps to laughing', () => {
      expect(matchesEmoticon('XD')).toBe('laughing');
    });
  });

  describe('word boundary — ambiguous emoticons should not fire mid-word', () => {
    function matchesInContext(context: string): string | undefined {
      return EMOTICON_RULES.find((r) => r.pattern.test(context))?.shortcode;
    }

    it('D: does not match inside "ID: "', () => {
      expect(matchesInContext('ID: ')).toBeUndefined();
    });

    it('D: does not match after a letter "aD: "', () => {
      expect(matchesInContext('aD: ')).toBeUndefined();
    });

    it('XD does not match after a letter "aXD "', () => {
      expect(matchesInContext('aXD ')).toBeUndefined();
    });

    it('XD does not match after a digit "0XD "', () => {
      expect(matchesInContext('0XD ')).toBeUndefined();
    });

    it('D: matches at start of text "D: "', () => {
      expect(matchesInContext('D: ')).toBe('anguished');
    });

    it('D: matches after a space "hey D: "', () => {
      expect(matchesInContext('hey D: ')).toBe('anguished');
    });

    it('XD matches at start of text "XD "', () => {
      expect(matchesInContext('XD ')).toBe('laughing');
    });

    it('XD matches after a space "lol XD "', () => {
      expect(matchesInContext('lol XD ')).toBe('laughing');
    });
  });

  describe('no false positives for colon-prefixed emoticons', () => {
    function matchesInContext(context: string): string | undefined {
      return EMOTICON_RULES.find((r) => r.pattern.test(context))?.shortcode;
    }

    it(':) does not match ":smile: " (existing shortcode syntax)', () => {
      // :smile: ends with : then space, not )
      expect(matchesInContext(':smile: ')).toBeUndefined();
    });
  });
});
