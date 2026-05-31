/**
 * Tests for scrollToSearchMatch scroll-container targeting.
 *
 * The bug: scrollToSearchMatch used el.scrollIntoView() which scrolls ALL
 * scrollable DOM ancestors, potentially pushing the breadcrumb bar off screen.
 * Fix: when a scroll container is provided, call container.scrollTo() directly.
 */

import { scrollToSearchMatch } from '../SearchPanel';

function makeMockElement(className: string, rect: Partial<DOMRect>): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.scrollIntoView = jest.fn();
  el.getBoundingClientRect = jest.fn(
    () =>
      ({
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      }) as DOMRect
  );
  return el;
}

function makeMockContainer(rect: Partial<DOMRect>, scrollTop = 0): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = jest.fn(
    () =>
      ({
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      }) as DOMRect
  );
  el.scrollTo = jest.fn();
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, writable: true });
  return el;
}

describe('scrollToSearchMatch', () => {
  afterEach(() => {
    // Remove any elements added to the document body
    document.body.innerHTML = '';
  });

  describe('with a scroll container', () => {
    it('calls container.scrollTo with centered position instead of scrollIntoView', () => {
      // container: top=100, height=500, scrollTop=0
      // element: top=800 (viewport), height=20
      // relativeTop = 800 - 100 + 0 = 700
      // centeredScrollTop = 700 - 250 + 10 = 460
      const container = makeMockContainer({ top: 100, height: 500 }, 0);
      const el = makeMockElement('search-result-current', { top: 800, height: 20 });
      document.body.appendChild(el);

      scrollToSearchMatch(container);

      expect(el.scrollIntoView).not.toHaveBeenCalled();
      expect(container.scrollTo).toHaveBeenCalledWith({ top: 460, behavior: 'smooth' });
    });

    it('accounts for existing scrollTop when calculating position', () => {
      // container: top=50, height=600, scrollTop=200
      // element: top=300 (viewport), height=30
      // relativeTop = 300 - 50 + 200 = 450
      // centeredScrollTop = 450 - 300 + 15 = 165
      const container = makeMockContainer({ top: 50, height: 600 }, 200);
      const el = makeMockElement('search-result-current', { top: 300, height: 30 });
      document.body.appendChild(el);

      scrollToSearchMatch(container);

      expect(container.scrollTo).toHaveBeenCalledWith({ top: 165, behavior: 'smooth' });
    });

    it('clamps scrollTop to 0 when element is near the top', () => {
      // container: top=100, height=500, scrollTop=0
      // element: top=110 (viewport), height=20
      // relativeTop = 110 - 100 + 0 = 10
      // centeredScrollTop = 10 - 250 + 10 = -230 → clamped to 0
      const container = makeMockContainer({ top: 100, height: 500 }, 0);
      const el = makeMockElement('search-result-current', { top: 110, height: 20 });
      document.body.appendChild(el);

      scrollToSearchMatch(container);

      expect(container.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });

    it('falls back to link-search-result-current sibling when no plain match', () => {
      const container = makeMockContainer({ top: 0, height: 500 }, 0);
      const hiddenSpan = document.createElement('span');
      hiddenSpan.className = 'link-search-result-current';
      const sibling = makeMockElement('link-chip', { top: 400, height: 24 });
      document.body.appendChild(hiddenSpan);
      hiddenSpan.insertAdjacentElement('afterend', sibling);

      scrollToSearchMatch(container);

      expect(container.scrollTo).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: 'smooth' })
      );
    });
  });

  describe('without a scroll container (fallback)', () => {
    it('falls back to scrollIntoView when container is null', () => {
      const el = makeMockElement('search-result-current', { top: 800, height: 20 });
      document.body.appendChild(el);

      scrollToSearchMatch(null);

      expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    });

    it('falls back to scrollIntoView when container is undefined', () => {
      const el = makeMockElement('search-result-current', { top: 400, height: 20 });
      document.body.appendChild(el);

      scrollToSearchMatch(undefined);

      expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    });

    it('does nothing when no match element exists and no container', () => {
      // No elements in DOM — should not throw
      expect(() => scrollToSearchMatch(null)).not.toThrow();
    });
  });
});
