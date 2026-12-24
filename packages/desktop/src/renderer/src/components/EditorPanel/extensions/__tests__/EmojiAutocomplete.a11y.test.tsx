/**
 * EmojiAutocomplete accessibility tests (WCAG 4.1.3)
 *
 * Focus stays in the text box while the emoji popup is open, so result counts, the active emoji and
 * the empty state must be announced through a status region.
 */

import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createRef } from 'react';
import { EmojiAutocomplete, type EmojiAutocompleteRef } from '../EmojiAutocomplete';

const items = [
  { shortcode: 'smile', name: 'smiling face', unicode: '😄', score: 1 },
  { shortcode: 'smirk', name: 'smirking face', unicode: '😏', score: 0.5 },
] as never[];

describe('EmojiAutocomplete accessibility', () => {
  it('announces the count and the active emoji', () => {
    render(<EmojiAutocomplete items={items} command={jest.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 suggestions. smiling face selected.');
  });

  it('announces the newly active emoji after arrow navigation', () => {
    const ref = createRef<EmojiAutocompleteRef>();
    render(<EmojiAutocomplete ref={ref} items={items} command={jest.fn()} />);
    act(() => {
      ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowRight' }) });
    });
    expect(screen.getByRole('status')).toHaveTextContent('2 suggestions. smirking face selected.');
  });

  it('announces when nothing matches', () => {
    render(<EmojiAutocomplete items={[]} command={jest.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('No emojis found');
  });
});
