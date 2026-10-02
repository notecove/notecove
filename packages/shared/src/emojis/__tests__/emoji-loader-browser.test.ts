import { loadBlobEmojis } from '../emoji-loader-browser.js';
import { EmojiRegistry } from '../emoji-registry.js';
import type { Emoji, EmojiPack } from '../emoji-types.js';

function unicodeEmoji(hexcode: string, shortcode: string): Emoji {
  return {
    shortcode,
    unicode: String.fromCodePoint(parseInt(hexcode.split('-')[0] ?? '0', 16)),
    hexcode,
    category: 'smileys',
    tags: [`${shortcode}-tag`],
    name: `${shortcode} name`,
  };
}

function pack(filenames: string[]): EmojiPack {
  return {
    id: 'blob',
    name: 'Blob',
    emojis: filenames.map((filename, i) => ({
      shortcode: `blob_${i}`,
      filename,
      category: 'blobs',
      tags: ['orig'],
    })),
  } as unknown as EmojiPack;
}

const url = (f: string): string => `./e/${f}`;

describe('loadBlobEmojis', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
  });

  it('takes shortcode, name and tags from the matching Unicode emoji', () => {
    const registry = new EmojiRegistry();
    registry.register(unicodeEmoji('1F600', 'grinning'));
    loadBlobEmojis(registry, pack(['emoji_u1f600.svg']), url);

    const blob = registry.get('blobgrinning');
    expect(blob).toBeDefined();
    expect(blob?.name).toBe('grinning name');
    expect(blob?.tags).toEqual(['orig', 'grinning-tag', 'blob_0']);
    expect(blob?.imageUrl).toBe('./e/emoji_u1f600.svg');
    expect(blob?.hexcode).toBe('1f600');
  });

  it('matches across separator, case and leading-zero differences', () => {
    const registry = new EmojiRegistry();
    registry.register(unicodeEmoji('0023-20E3', 'keycap_hash'));
    loadBlobEmojis(registry, pack(['emoji_u23_20e3.svg']), url);
    expect(registry.get('blobkeycap_hash')).toBeDefined();
  });

  it('keeps the original shortcode when no Unicode emoji matches', () => {
    const registry = new EmojiRegistry();
    registry.register(unicodeEmoji('1F600', 'grinning'));
    loadBlobEmojis(registry, pack(['emoji_u1f601.svg']), url);
    expect(registry.get('blob_0')).toBeDefined();
  });

  it('uses the first Unicode emoji when several share a hexcode', () => {
    const registry = new EmojiRegistry();
    registry.register(unicodeEmoji('1F600', 'first'));
    registry.register(unicodeEmoji('1f600', 'second'));
    loadBlobEmojis(registry, pack(['emoji_u1f600.svg']), url);
    expect(registry.get('blobfirst')).toBeDefined();
    expect(registry.get('blobsecond')).toBeUndefined();
  });

  it('ignores registered emojis that are not Unicode emojis', () => {
    const registry = new EmojiRegistry();
    registry.register({
      shortcode: 'custom',
      hexcode: '1f600',
      category: 'x',
      tags: [],
    });
    loadBlobEmojis(registry, pack(['emoji_u1f600.svg']), url);
    expect(registry.get('blobcustom')).toBeUndefined();
  });

  // The renderer blocks first paint on this call, so it must scale linearly.
  it('loads a full-size pack against a full-size registry quickly', () => {
    const registry = new EmojiRegistry();
    for (let i = 0; i < 4000; i++) {
      registry.register(unicodeEmoji((0x10000 + i).toString(16), `u${i}`));
    }
    const files = Array.from(
      { length: 2800 },
      (_, i) => `emoji_u${(0x10000 + i * 2).toString(16)}.svg`
    );

    const start = Date.now();
    loadBlobEmojis(registry, pack(files), url);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
