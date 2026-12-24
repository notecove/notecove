import {
  resolveHeadingSuffix,
  resolveNoteLinkAriaLabel,
  resolveNoteLinkClassName,
} from '../note-link-display.js';

describe('resolveHeadingSuffix', () => {
  it('returns empty, not-broken when there is no heading id', () => {
    expect(resolveHeadingSuffix(null, undefined)).toEqual({ suffix: '', isHeadingBroken: false });
    expect(resolveHeadingSuffix(undefined, 'Some Heading')).toEqual({
      suffix: '',
      isHeadingBroken: false,
    });
  });

  it('returns the heading text as a suffix when found', () => {
    expect(resolveHeadingSuffix('h_abc12345', 'My Heading')).toEqual({
      suffix: '#My Heading',
      isHeadingBroken: false,
    });
  });

  it('marks the heading broken when the fetch resolved to not-found (null)', () => {
    expect(resolveHeadingSuffix('h_abc12345', null)).toEqual({
      suffix: '#[heading not found]',
      isHeadingBroken: true,
    });
  });

  it('shows nothing yet while the heading fetch is still in flight (undefined)', () => {
    expect(resolveHeadingSuffix('h_abc12345', undefined)).toEqual({
      suffix: '',
      isHeadingBroken: false,
    });
  });
});

describe('resolveNoteLinkClassName', () => {
  it('prioritizes the broken-note class over a broken heading', () => {
    expect(resolveNoteLinkClassName({ isNoteBroken: true, isHeadingBroken: true })).toBe(
      'inter-note-link-broken'
    );
  });

  it('uses the broken-heading class when only the heading is broken', () => {
    expect(resolveNoteLinkClassName({ isNoteBroken: false, isHeadingBroken: true })).toBe(
      'inter-note-link-heading-broken'
    );
  });

  it('uses the plain class when nothing is broken', () => {
    expect(resolveNoteLinkClassName({ isNoteBroken: false, isHeadingBroken: false })).toBe(
      'inter-note-link'
    );
  });
});

describe('resolveNoteLinkAriaLabel', () => {
  it('labels a broken note link', () => {
    expect(
      resolveNoteLinkAriaLabel({ title: 'My Note', isNoteBroken: true, isHeadingBroken: false })
    ).toBe('Broken link to My Note');
  });

  it('labels a cross-note link with a broken heading, naming the note', () => {
    expect(
      resolveNoteLinkAriaLabel({ title: 'My Note', isNoteBroken: false, isHeadingBroken: true })
    ).toBe('Link to My Note (heading not found)');
  });

  it('labels a same-note link with a broken heading as "this note"', () => {
    expect(
      resolveNoteLinkAriaLabel({
        title: 'My Note',
        isNoteBroken: false,
        isHeadingBroken: true,
        isSameNoteLink: true,
      })
    ).toBe('Link to this note (heading not found)');
  });

  it('labels a same-note link to a resolved heading', () => {
    expect(
      resolveNoteLinkAriaLabel({
        title: 'My Note',
        isNoteBroken: false,
        isHeadingBroken: false,
        isSameNoteLink: true,
        sameNoteHeadingText: 'My Heading',
      })
    ).toBe('Link to heading My Heading');
  });

  it('labels a same-note link still loading its heading text', () => {
    expect(
      resolveNoteLinkAriaLabel({
        title: 'My Note',
        isNoteBroken: false,
        isHeadingBroken: false,
        isSameNoteLink: true,
        sameNoteHeadingText: undefined,
      })
    ).toBe('Link to heading loading...');
  });

  it('labels a plain cross-note link', () => {
    expect(
      resolveNoteLinkAriaLabel({ title: 'My Note', isNoteBroken: false, isHeadingBroken: false })
    ).toBe('Link to My Note');
  });
});
