import { TIPS } from '../tips';

describe('TIPS', () => {
  it('every tip has a non-empty id, title, and content', () => {
    for (const tip of TIPS) {
      expect(tip.id.trim()).not.toBe('');
      expect(tip.title.trim()).not.toBe('');
      expect(tip.content.trim()).not.toBe('');
    }
  });

  it('all tip ids are unique', () => {
    const ids = TIPS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
