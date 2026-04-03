/**
 * Tests for emoji-content-editable-utils: serializeContent and renderValueToDom
 *
 * Focuses on newline handling — the primary bug is that serializeContent
 * drops newlines created by Enter keypresses in contenteditable (which
 * Chromium represents as <div> and <br> elements).
 */

import { getEmojiRegistry } from '@notecove/shared';
import { serializeContent, renderValueToDom } from '../emoji-content-editable-utils';

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: ['happy'],
      name: 'Smile',
    });
  }
  if (!registry.get('blobwave')) {
    registry.register({
      shortcode: 'blobwave',
      imageUrl: './emojis/blob-emoji/blobwave.svg',
      category: 'blob-emoji',
      tags: ['wave'],
      name: 'Blob Wave',
    });
  }
});

/** Helper to build a contenteditable-like container with child nodes */
function makeContainer(...children: (string | Node)[]): HTMLDivElement {
  const div = document.createElement('div');
  for (const child of children) {
    if (typeof child === 'string') {
      div.appendChild(document.createTextNode(child));
    } else {
      div.appendChild(child);
    }
  }
  return div;
}

function makeBr(): HTMLBRElement {
  return document.createElement('br');
}

function makeDiv(...children: (string | Node)[]): HTMLDivElement {
  const div = document.createElement('div');
  for (const child of children) {
    if (typeof child === 'string') {
      div.appendChild(document.createTextNode(child));
    } else {
      div.appendChild(child);
    }
  }
  return div;
}

// ── serializeContent ─────────────────────────────────────────────────────────

describe('serializeContent', () => {
  it('serializes plain text', () => {
    const container = makeContainer('hello world');
    expect(serializeContent(container)).toBe('hello world');
  });

  it('serializes a <br> element as a newline', () => {
    // "hello" + <br> + "world"
    const container = makeContainer('hello', makeBr(), 'world');
    expect(serializeContent(container)).toBe('hello\nworld');
  });

  it('serializes multiple <br> elements as multiple newlines', () => {
    // "hello" + <br> + <br> + "world"  → blank line between
    const container = makeContainer('hello', makeBr(), makeBr(), 'world');
    expect(serializeContent(container)).toBe('hello\n\nworld');
  });

  it('serializes <div> wrappers as newlines (Chromium Enter behavior)', () => {
    // Chromium wraps each new line in a <div>:
    // "line1" + <div>line2</div> + <div>line3</div>
    const container = makeContainer('line1', makeDiv('line2'), makeDiv('line3'));
    expect(serializeContent(container)).toBe('line1\nline2\nline3');
  });

  it('serializes <div><br></div> (blank line) as a newline', () => {
    // Chromium creates <div><br></div> for a blank line:
    // "hello" + <div><br></div> + <div>world</div>
    const container = makeContainer('hello', makeDiv(makeBr()), makeDiv('world'));
    expect(serializeContent(container)).toBe('hello\n\nworld');
  });

  it('serializes multiple blank lines', () => {
    // "a" + <div><br></div> + <div><br></div> + <div>b</div>
    const container = makeContainer('a', makeDiv(makeBr()), makeDiv(makeBr()), makeDiv('b'));
    expect(serializeContent(container)).toBe('a\n\n\nb');
  });

  it('serializes emoji spans alongside newlines', () => {
    const emojiSpan = document.createElement('span');
    emojiSpan.dataset['shortcode'] = 'smile';
    // "hello" + :smile: + <br> + "world"
    const container = makeContainer('hello ', emojiSpan, makeBr(), 'world');
    expect(serializeContent(container)).toBe('hello :smile:\nworld');
  });

  it('handles trailing <br> at end of content', () => {
    const container = makeContainer('hello', makeBr());
    expect(serializeContent(container)).toBe('hello\n');
  });

  it('handles content starting with a <div>', () => {
    // When all content is in divs (e.g. after pressing Enter on first line):
    // <div>line1</div> + <div>line2</div>
    const container = makeContainer(makeDiv('line1'), makeDiv('line2'));
    expect(serializeContent(container)).toBe('line1\nline2');
  });
});

// ── renderValueToDom ─────────────────────────────────────────────────────────

describe('renderValueToDom', () => {
  const getEmoji = (shortcode: string) => getEmojiRegistry().get(shortcode);

  it('renders plain text as a text node', () => {
    const container = document.createElement('div');
    renderValueToDom(container, 'hello world', getEmoji);
    expect(container.textContent).toBe('hello world');
  });

  it('renders newlines as <br> elements', () => {
    const container = document.createElement('div');
    renderValueToDom(container, 'hello\nworld', getEmoji);
    const brs = container.querySelectorAll('br');
    expect(brs.length).toBe(1);
    expect(container.textContent).toBe('helloworld'); // textContent strips <br>
    // Verify structure: text, br, text
    const nodes = Array.from(container.childNodes);
    expect(nodes[0]!.textContent).toBe('hello');
    expect((nodes[1] as HTMLElement).tagName).toBe('BR');
    expect(nodes[2]!.textContent).toBe('world');
  });

  it('renders multiple newlines as multiple <br> elements', () => {
    const container = document.createElement('div');
    renderValueToDom(container, 'a\n\nb', getEmoji);
    const brs = container.querySelectorAll('br');
    expect(brs.length).toBe(2);
  });

  it('renders newlines mixed with emoji shortcodes', () => {
    const container = document.createElement('div');
    renderValueToDom(container, 'hello :smile:\nworld', getEmoji);
    const brs = container.querySelectorAll('br');
    expect(brs.length).toBe(1);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).toContain('world');
  });

  it('round-trips: serialize(render(value)) preserves newlines', () => {
    const container = document.createElement('div');
    const original = 'line1\nline2\n\nline4';
    renderValueToDom(container, original, getEmoji);
    const serialized = serializeContent(container);
    expect(serialized).toBe(original);
  });

  it('round-trips with emoji and newlines', () => {
    const container = document.createElement('div');
    // Unicode emoji shortcodes get rendered as unicode chars, so the round-trip
    // won't preserve the shortcode form — this is by design.
    renderValueToDom(container, 'hello :smile:\nworld', getEmoji);
    const serialized = serializeContent(container);
    expect(serialized).toBe('hello 😊\nworld');
  });

  it('renders trailing newline', () => {
    const container = document.createElement('div');
    renderValueToDom(container, 'hello\n', getEmoji);
    const brs = container.querySelectorAll('br');
    expect(brs.length).toBe(1);
  });
});
