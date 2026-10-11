/* eslint-disable jsx-a11y/no-autofocus -- tests exercise the autoFocus prop of the component under test */
/**
 * EmojiTextField Component Tests
 *
 * Tests for emoji autocomplete in contenteditable input fields.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EmojiTextField } from '../EmojiTextField';
import { getEmojiRegistry } from '@notecove/shared';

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
  if (!registry.get('thumbsup')) {
    registry.register({
      shortcode: 'thumbsup',
      unicode: '👍',
      category: 'people',
      tags: ['good'],
      name: 'Thumbs Up',
    });
  }
  if (!registry.get('heart')) {
    registry.register({
      shortcode: 'heart',
      unicode: '❤️',
      category: 'symbols',
      tags: ['love'],
      name: 'Heart',
    });
  }
  if (!registry.get('blobwave')) {
    registry.register({
      shortcode: 'blobwave',
      imageUrl: './emojis/blob-emoji/blobwave.svg',
      category: 'blob-emoji',
      tags: ['wave', 'hello'],
      name: 'Blob Wave',
    });
  }
});

/**
 * Helper to simulate typing in a contenteditable element.
 * Sets text content, positions the cursor, and fires an input event.
 */
function simulateTyping(element: HTMLElement, text: string, cursorPos?: number): void {
  // Clear and set text
  element.innerHTML = '';
  const textNode = document.createTextNode(text);
  element.appendChild(textNode);

  const pos = cursorPos ?? text.length;

  // Set selection (cursor position)
  const range = document.createRange();
  range.setStart(textNode, Math.min(pos, text.length));
  range.setEnd(textNode, Math.min(pos, text.length));
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);

  fireEvent.input(element);
}

describe('EmojiTextField', () => {
  it('renders a contenteditable div (not an input)', () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    expect(input.tagName).not.toBe('INPUT');
    expect(input).toHaveAttribute('contenteditable', 'true');
  });

  it('displays value prop as text content', () => {
    render(<EmojiTextField value="Hello world" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    expect(input.textContent).toBe('Hello world');
  });

  it('renders custom emoji in value prop as img', () => {
    render(<EmojiTextField value=":blobwave: hello" onChange={jest.fn()} />);
    const img = screen.getByRole('img', { name: /blob wave/i });
    expect(img).toBeInTheDocument();
  });

  it('renders unicode emoji shortcode in value prop as unicode char', () => {
    render(<EmojiTextField value=":smile: hello" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    // :smile: is a unicode emoji, so it renders as the actual character
    expect(input.textContent).toContain('😊');
    expect(input.textContent).not.toContain(':smile:');
  });

  it('shows emoji autocomplete popup when user types :', async () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':smi', 4);
    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });
  });

  it('does not show autocomplete popup when no : trigger', () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, 'hello', 5);
    expect(screen.queryByRole('listbox', { hidden: true })).not.toBeInTheDocument();
  });

  it('inserts unicode character (not shortcode) when unicode emoji selected from autocomplete', async () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':smi', 4);

    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });

    const smileOption = screen.getByRole('option', { name: /smile/i, hidden: true });
    fireEvent.click(smileOption);

    // Should insert the unicode character, not the raw shortcode
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining('😊'));
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastCall).not.toContain(':smile:');
  });

  it('inserts custom emoji as :shortcode: in value when selected from autocomplete', async () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':blobwav', 8);

    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });

    const blobOption = screen.getByRole('option', { name: /blob wave/i, hidden: true });
    fireEvent.click(blobOption);

    // Custom emoji → :shortcode: in the serialized value so EmojiText can render it
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining(':blobwave:'));
  });

  it('renders custom emoji as img in the div after autocomplete selection', async () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':blobwav', 8);

    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });

    const blobOption = screen.getByRole('option', { name: /blob wave/i, hidden: true });
    // Simulate real browser click: mousedown fires first, then click
    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    blobOption.dispatchEvent(mouseDownEvent);
    fireEvent.click(blobOption);

    // After selection, the div should show an img for the blob emoji
    await waitFor(() => {
      const img = screen.queryByRole('img', { name: /blob wave/i });
      expect(img).toBeInTheDocument();
    });
  });

  it('replaces completed unicode shortcode with emoji character while typing', () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');

    // Simulate the user finishing the shortcode (typing the closing :)
    simulateTyping(input, ':smile:', 7);

    // Should call onChange with the unicode character replacing the shortcode
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining('😊'));
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastCall).not.toContain(':smile:');
  });

  it('replaces completed custom emoji shortcode with img span while typing', async () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');

    // Simulate typing :blobwave: (completing the shortcode)
    simulateTyping(input, ':blobwave:', 10);

    // The onChange should be called with :blobwave: (serialized form of the img span)
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(expect.stringContaining(':blobwave:'));
    });

    // And the div should have an img element
    const img = input.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('alt', ':blobwave:');
  });

  it('closes popup when Escape is pressed', async () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':smi', 4);

    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { hidden: true })).not.toBeInTheDocument();
  });

  it('popup Paper prevents default on mousedown to keep input focused', async () => {
    render(<EmojiTextField value="" onChange={jest.fn()} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, ':smi', 4);

    await waitFor(() => {
      expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
    });

    const listbox = screen.getByRole('listbox', { hidden: true });
    const paper = listbox.closest('[class*="MuiPaper"]') ?? listbox.parentElement;
    expect(paper).not.toBeNull();

    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    paper!.dispatchEvent(mouseDownEvent);

    expect(mouseDownEvent.defaultPrevented).toBe(true);
  });

  it('passes aria-label via inputProps', () => {
    render(
      <EmojiTextField
        value="test"
        onChange={jest.fn()}
        inputProps={{ 'aria-label': 'task title' }}
      />
    );
    expect(screen.getByRole('textbox', { name: 'task title' })).toBeInTheDocument();
  });

  it('shows placeholder text', () => {
    render(<EmojiTextField value="" onChange={jest.fn()} placeholder="Enter title" />);
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('data-placeholder', 'Enter title');
  });

  it('disables editing when disabled prop is true', () => {
    render(<EmojiTextField value="test" onChange={jest.fn()} disabled />);
    const input = screen.getByRole('textbox');
    expect(input).not.toHaveAttribute('contenteditable', 'true');
  });

  it('autoFocuses the field when autoFocus prop is set', () => {
    render(<EmojiTextField value="" onChange={jest.fn()} autoFocus />);
    const input = screen.getByRole('textbox');
    expect(document.activeElement).toBe(input);
  });

  it('calls onChange with serialized value on input', () => {
    const onChange = jest.fn();
    render(<EmojiTextField value="" onChange={onChange} />);
    const input = screen.getByRole('textbox');
    simulateTyping(input, 'hello', 5);
    expect(onChange).toHaveBeenCalledWith('hello');
  });

  it('clears DOM content when value prop is reset to empty while focused', () => {
    const onChange = jest.fn();
    const { rerender } = render(<EmojiTextField value="My Task" onChange={onChange} autoFocus />);
    const input = screen.getByRole('textbox');

    // Verify initial content rendered and field is focused
    expect(input.textContent).toBe('My Task');
    expect(document.activeElement).toBe(input);

    // Parent resets value to empty (simulating dialog reopen reset)
    rerender(<EmojiTextField value="" onChange={onChange} autoFocus />);

    // DOM should be cleared even though the field is focused
    expect(input.textContent).toBe('');
  });
});
