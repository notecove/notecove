/**
 * Emoji Registry Tests
 */

import { EmojiRegistry } from '../emoji-registry';
import type { Emoji } from '../emoji-types';

describe('EmojiRegistry', () => {
  let registry: EmojiRegistry;

  beforeEach(() => {
    registry = new EmojiRegistry();
  });

  describe('register', () => {
    it('should register an emoji', () => {
      const emoji: Emoji = {
        shortcode: 'smile',
        unicode: '😊',
        category: 'smileys',
        tags: ['happy', 'smile'],
        name: 'Smiling Face',
      };

      registry.register(emoji);

      expect(registry.get('smile')).toEqual(emoji);
    });

    it('should register multiple emojis', () => {
      const emojis: Emoji[] = [
        {
          shortcode: 'smile',
          unicode: '😊',
          category: 'smileys',
          tags: ['happy'],
          name: 'Smiling Face',
        },
        {
          shortcode: 'grin',
          unicode: '😁',
          category: 'smileys',
          tags: ['happy', 'grin'],
          name: 'Grinning Face',
        },
      ];

      registry.registerMany(emojis);

      expect(registry.get('smile')).toBeDefined();
      expect(registry.get('grin')).toBeDefined();
      expect(registry.getAll()).toHaveLength(2);
    });
  });

  describe('search', () => {
    beforeEach(() => {
      const emojis: Emoji[] = [
        {
          shortcode: 'smile',
          unicode: '😊',
          category: 'smileys',
          tags: ['happy', 'face'],
          name: 'Smiling Face',
        },
        {
          shortcode: 'grin',
          unicode: '😁',
          category: 'smileys',
          tags: ['happy', 'grin'],
          name: 'Grinning Face',
        },
        {
          shortcode: 'blobsmile',
          imageUrl: '/blob-smile.svg',
          category: 'blob-emoji',
          tags: ['smile', 'happy'],
          name: 'Blob Smile',
        },
        {
          shortcode: 'cat',
          unicode: '🐱',
          category: 'animals',
          tags: ['animal', 'cat'],
          name: 'Cat Face',
        },
      ];

      registry.registerMany(emojis);
    });

    it('should find exact shortcode match', () => {
      const results = registry.search('smile');

      expect(results).toHaveLength(2); // smile and blobsmile
      expect(results[0].emoji.shortcode).toBe('smile'); // Exact match should be first
      expect(results[0].score).toBeGreaterThan(results[1].score);
    });

    it('should find prefix match', () => {
      const results = registry.search('sm');

      expect(results.length).toBeGreaterThan(0);
      const shortcodes = results.map((r) => r.emoji.shortcode);
      expect(shortcodes).toContain('smile');
    });

    it('should find tag match', () => {
      const results = registry.search('happy');

      expect(results.length).toBeGreaterThan(0);
      const shortcodes = results.map((r) => r.emoji.shortcode);
      expect(shortcodes).toContain('smile');
      expect(shortcodes).toContain('grin');
    });

    it('should return empty array for no matches', () => {
      const results = registry.search('xyz123');

      expect(results).toHaveLength(0);
    });

    it('should limit results', () => {
      const results = registry.search('s', 2);

      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should sort by relevance', () => {
      const results = registry.search('smile');

      // Should be sorted by descending score
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });
  });

  describe('getByCategory', () => {
    it('should return emojis by category', () => {
      const emojis: Emoji[] = [
        {
          shortcode: 'smile',
          unicode: '😊',
          category: 'smileys',
          tags: [],
        },
        {
          shortcode: 'grin',
          unicode: '😁',
          category: 'smileys',
          tags: [],
        },
        {
          shortcode: 'cat',
          unicode: '🐱',
          category: 'animals',
          tags: [],
        },
      ];

      registry.registerMany(emojis);

      const smileys = registry.getByCategory('smileys');
      expect(smileys).toHaveLength(2);

      const animals = registry.getByCategory('animals');
      expect(animals).toHaveLength(1);
    });
  });

  describe('getStats', () => {
    it('should return accurate statistics', () => {
      const emojis: Emoji[] = [
        {
          shortcode: 'smile',
          unicode: '😊',
          category: 'smileys',
          tags: [],
        },
        {
          shortcode: 'blobsmile',
          imageUrl: '/blob.svg',
          category: 'blob-emoji',
          tags: [],
        },
      ];

      registry.registerMany(emojis);

      const stats = registry.getStats();

      expect(stats.totalEmojis).toBe(2);
      expect(stats.unicodeEmojis).toBe(1);
      expect(stats.customEmojis).toBe(1);
      expect(stats.categories['smileys']).toBe(1);
      expect(stats.categories['blob-emoji']).toBe(1);
    });
  });

  describe('performance', () => {
    it('should handle large registry efficiently', () => {
      // Register 1000 emojis
      const emojis: Emoji[] = [];
      for (let i = 0; i < 1000; i++) {
        emojis.push({
          shortcode: `emoji${i}`,
          unicode: '😊',
          category: 'test',
          tags: [`tag${i}`, 'common'],
        });
      }

      const startRegister = Date.now();
      registry.registerMany(emojis);
      const registerTime = Date.now() - startRegister;

      expect(registerTime).toBeLessThan(500); // Should register 1000 emojis in < 500ms

      // Search should be fast
      const startSearch = Date.now();
      const results = registry.search('emoji');
      const searchTime = Date.now() - startSearch;

      expect(searchTime).toBeLessThan(500); // Should search in < 500ms
      expect(results.length).toBeGreaterThan(0);
    });
  });
});
