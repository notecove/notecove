import { isClipped, syncClippedTitle, syncChipTitleOnHover } from '../clipped-title';

function el(scrollWidth: number, clientWidth: number, heights?: [number, number]): HTMLElement {
  const node = document.createElement('span');
  if (heights) {
    Object.defineProperty(node, 'scrollHeight', { value: heights[0] });
    Object.defineProperty(node, 'clientHeight', { value: heights[1] });
  }
  Object.defineProperty(node, 'scrollWidth', { value: scrollWidth });
  Object.defineProperty(node, 'clientWidth', { value: clientWidth });
  return node;
}

describe('isClipped', () => {
  it('is true when content is wider than the box', () => {
    expect(isClipped(el(500, 400))).toBe(true);
  });

  it('is true when a line-clamped box is taller than it shows', () => {
    expect(isClipped(el(400, 400, [60, 40]))).toBe(true);
  });

  it('is false when content fits', () => {
    expect(isClipped(el(400, 400))).toBe(false);
  });
});

describe('syncClippedTitle', () => {
  it('sets the title when clipped', () => {
    const node = el(500, 400);
    syncClippedTitle(node, 'Full text');
    expect(node.getAttribute('title')).toBe('Full text');
  });

  it('removes a stale title when no longer clipped', () => {
    const node = el(300, 400);
    node.setAttribute('title', 'Old');
    syncClippedTitle(node, 'Full text');
    expect(node.hasAttribute('title')).toBe(false);
  });

  it('measures one element and titles another', () => {
    const inner = el(500, 400);
    const chip = document.createElement('span');
    syncClippedTitle(inner, 'Full text', chip);
    expect(chip.getAttribute('title')).toBe('Full text');
    expect(inner.hasAttribute('title')).toBe(false);
  });

  it('does nothing for empty text', () => {
    const node = el(500, 400);
    syncClippedTitle(node, '');
    expect(node.hasAttribute('title')).toBe(false);
  });
});

describe('syncChipTitleOnHover', () => {
  function hover(target: HTMLElement) {
    const event = new MouseEvent('mouseover', { bubbles: true });
    target.dispatchEvent(event);
    return event;
  }

  it('titles the matching chip when a child is hovered', () => {
    const chip = el(500, 400);
    chip.className = 'my-chip';
    chip.textContent = 'Full chip text';
    const child = document.createElement('b');
    chip.appendChild(child);
    document.body.appendChild(chip);
    chip.addEventListener('mouseover', (e) => syncChipTitleOnHover(e, '.my-chip'));
    hover(child);
    expect(chip.getAttribute('title')).toBe('Full chip text');
  });

  it('ignores hovers outside a chip', () => {
    const other = el(500, 400);
    syncChipTitleOnHover({ target: other } as unknown as Event, '.my-chip');
    expect(other.hasAttribute('title')).toBe(false);
  });
});
