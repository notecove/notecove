/**
 * Tests for CommentContent component
 *
 * Tests that @-mentions, URLs, emoji shortcodes, note links, and task links
 * are correctly parsed and rendered.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { getEmojiRegistry } from '@notecove/shared';
import { CommentContent } from '../CommentContent';

// Register test emojis before tests run
beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: ['happy'],
      name: 'Smiling Face',
    });
  }
  if (!registry.get('blobwink')) {
    registry.register({
      shortcode: 'blobwink',
      imageUrl: 'https://example.com/blobwink.svg',
      category: 'blob-emoji',
      tags: ['wink'],
      name: 'Blob Wink',
      animated: false,
    });
  }
});

// Mock electronAPI for URL click tests
const mockOpenExternal = jest.fn();
Object.defineProperty(window, 'electronAPI', {
  value: {
    shell: { openExternal: mockOpenExternal },
  },
  writable: true,
});

const theme = createTheme();

const renderWithTheme = (ui: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);
};

describe('CommentContent', () => {
  it('renders plain text without mentions', () => {
    renderWithTheme(<CommentContent content="This is a regular comment" />);
    expect(screen.getByText('This is a regular comment')).toBeInTheDocument();
  });

  it('renders a single mention with styling', () => {
    renderWithTheme(<CommentContent content="Hello @drew" />);
    expect(screen.getByText('Hello')).toBeInTheDocument();
    expect(screen.getByText('@drew')).toBeInTheDocument();
    // Check that @drew has the mention styling (Box component with specific sx props)
    const mention = screen.getByText('@drew');
    expect(mention.tagName.toLowerCase()).toBe('span');
  });

  it('renders multiple mentions', () => {
    const { container } = renderWithTheme(<CommentContent content="@alice and @bob are here" />);
    expect(screen.getByText('@alice')).toBeInTheDocument();
    expect(screen.getByText('@bob')).toBeInTheDocument();
    // Verify full content is present
    expect(container.textContent).toContain('and');
    expect(container.textContent).toContain('are here');
  });

  it('renders mentions with numbers and underscores', () => {
    renderWithTheme(<CommentContent content="Hey @user_123" />);
    expect(screen.getByText('@user_123')).toBeInTheDocument();
  });

  it('renders empty content', () => {
    const { container } = renderWithTheme(<CommentContent content="" />);
    expect(container.textContent).toBe('');
  });

  it('renders content that is only a mention', () => {
    renderWithTheme(<CommentContent content="@everyone" />);
    expect(screen.getByText('@everyone')).toBeInTheDocument();
  });

  it('highlights @ patterns even in email-like text', () => {
    // The regex @\w+ will match @example in an email
    // This is acceptable - mentioning from within emails isn't a typical use case
    renderWithTheme(<CommentContent content="Contact user@example.com" />);
    // The @example part will be highlighted
    expect(screen.getByText('@example')).toBeInTheDocument();
  });

  it('preserves whitespace in content', () => {
    renderWithTheme(<CommentContent content="Line 1\nLine 2" />);
    expect(screen.getByText(/Line 1/)).toBeInTheDocument();
  });

  it('uses pre-wrap for plain text content with newlines', () => {
    const { container } = renderWithTheme(<CommentContent content="Line 1\nLine 2" />);
    // Plain text (single string part) should still use pre-wrap so newlines display
    const typography = container.querySelector('p, div, span');
    expect(typography).toBeTruthy();
    const style = window.getComputedStyle(typography!);
    expect(style.whiteSpace).toBe('pre-wrap');
  });

  it('handles mentions at the start of content', () => {
    renderWithTheme(<CommentContent content="@admin please review" />);
    expect(screen.getByText('@admin')).toBeInTheDocument();
    expect(screen.getByText('please review')).toBeInTheDocument();
  });

  it('handles mentions at the end of content', () => {
    renderWithTheme(<CommentContent content="Thanks @helper" />);
    expect(screen.getByText('Thanks')).toBeInTheDocument();
    expect(screen.getByText('@helper')).toBeInTheDocument();
  });

  it('handles consecutive mentions', () => {
    renderWithTheme(<CommentContent content="@alice @bob @charlie" />);
    expect(screen.getByText('@alice')).toBeInTheDocument();
    expect(screen.getByText('@bob')).toBeInTheDocument();
    expect(screen.getByText('@charlie')).toBeInTheDocument();
  });

  // --- URL rendering ---

  it('renders a URL as a clickable link', () => {
    renderWithTheme(<CommentContent content="Check out https://example.com for more" />);
    const link = screen.getByRole('link', { name: 'https://example.com' });
    expect(link).toBeInTheDocument();
    expect(link.tagName.toLowerCase()).toBe('a');
  });

  it('opens URL in external browser on click', () => {
    mockOpenExternal.mockClear();
    renderWithTheme(<CommentContent content="https://example.com" />);
    const link = screen.getByRole('link');
    fireEvent.click(link);
    expect(mockOpenExternal).toHaveBeenCalledWith('https://example.com');
  });

  it('renders multiple URLs', () => {
    renderWithTheme(<CommentContent content="See https://foo.com and https://bar.com" />);
    expect(screen.getByRole('link', { name: 'https://foo.com' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://bar.com' })).toBeInTheDocument();
  });

  it('renders URL mixed with mention', () => {
    const { container } = renderWithTheme(
      <CommentContent content="@drew see https://example.com please" />
    );
    expect(screen.getByText('@drew')).toBeInTheDocument();
    expect(screen.getByRole('link')).toBeInTheDocument();
    expect(container.textContent).toContain('please');
  });

  // --- Emoji shortcode rendering ---

  it('renders a known unicode emoji shortcode', () => {
    const { container } = renderWithTheme(<CommentContent content="Hello :smile: world" />);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).not.toContain(':smile:');
  });

  it('renders a known custom emoji shortcode as img', () => {
    renderWithTheme(<CommentContent content="Hello :blobwink: world" />);
    const img = screen.getByRole('img', { name: 'Blob Wink' });
    expect(img).toBeInTheDocument();
  });

  it('leaves unknown emoji shortcodes as plain text', () => {
    const { container } = renderWithTheme(
      <CommentContent content="Hello :totally_unknown_xyz: world" />
    );
    expect(container.textContent).toContain(':totally_unknown_xyz:');
  });

  it('renders emoji mixed with mention', () => {
    const { container } = renderWithTheme(<CommentContent content="@drew :smile: great work!" />);
    expect(screen.getByText('@drew')).toBeInTheDocument();
    expect(container.textContent).toContain('😊');
  });

  // --- Note link rendering ---

  it('renders a note link as a chip showing the title', () => {
    // 26-char base32 note ID
    renderWithTheme(
      <CommentContent content="See [[abcdefghijklmnopqrstuvwxyz|My Important Note]] for details" />
    );
    expect(screen.getByText('My Important Note')).toBeInTheDocument();
    // The raw link syntax should not appear
    const { container } = render(
      <ThemeProvider theme={createTheme()}>
        <CommentContent content="[[abcdefghijklmnopqrstuvwxyz|My Important Note]]" />
      </ThemeProvider>
    );
    expect(container.textContent).not.toContain('abcdefghijklmnopqrstuvwxyz');
  });

  it('renders a note link with heading as a chip', () => {
    renderWithTheme(
      <CommentContent content="[[abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]" />
    );
    expect(screen.getByText('My Note#Section')).toBeInTheDocument();
  });

  it('renders multiple note links', () => {
    renderWithTheme(
      <CommentContent content="Compare [[abcdefghijklmnopqrstuvwxyz|Note A]] and [[abcdefghijklmnopqrstuvwx12|Note B]]" />
    );
    expect(screen.getByText('Note A')).toBeInTheDocument();
    expect(screen.getByText('Note B')).toBeInTheDocument();
  });

  // --- N:-prefixed note link alias rendering (GH #114) ---

  it('renders an [[N:id|title]] note link as a chip showing the title', () => {
    renderWithTheme(
      <CommentContent content="See [[N:abcdefghijklmnopqrstuvwxyz|My Important Note]] for details" />
    );
    expect(screen.getByText('My Important Note')).toBeInTheDocument();
    const { container } = render(
      <ThemeProvider theme={createTheme()}>
        <CommentContent content="[[N:abcdefghijklmnopqrstuvwxyz|My Important Note]]" />
      </ThemeProvider>
    );
    expect(container.textContent).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(container.textContent).not.toContain('N:abcdefghijklmnopqrstuvwxyz');
  });

  it('renders lowercase n: prefix note links', () => {
    renderWithTheme(<CommentContent content="[[n:abcdefghijklmnopqrstuvwxyz|My Note]]" />);
    expect(screen.getByText('My Note')).toBeInTheDocument();
  });

  it('renders an [[N:id#heading|title]] note link with heading as a chip', () => {
    renderWithTheme(
      <CommentContent content="[[N:abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]" />
    );
    expect(screen.getByText('My Note#Section')).toBeInTheDocument();
  });

  it('opens the note on click for an [[N:id#heading|title]] link, with the heading', () => {
    const onOpenNote = jest.fn();
    render(
      <CommentContent
        content="[[N:abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]"
        onOpenNote={onOpenNote}
      />
    );
    fireEvent.click(screen.getByText('My Note#Section'));
    expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', 'h_abcd1234');
  });

  // --- Task link rendering ---

  it('renders a task link as a chip showing the title', () => {
    // 26-char base32 task ID
    renderWithTheme(
      <CommentContent content="Blocked by [[T:abcdefghijklmnopqrstuvwxyz|Fix the login bug]]" />
    );
    expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
    const { container } = render(
      <ThemeProvider theme={createTheme()}>
        <CommentContent content="[[T:abcdefghijklmnopqrstuvwxyz|Fix the login bug]]" />
      </ThemeProvider>
    );
    expect(container.textContent).not.toContain('abcdefghijklmnopqrstuvwxyz');
  });

  it('renders lowercase t: prefix task links', () => {
    renderWithTheme(
      <CommentContent content="[[t:abcdefghijklmnopqrstuvwxyz|Fix the login bug]]" />
    );
    expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
  });

  it('renders multiple task links', () => {
    renderWithTheme(
      <CommentContent content="See [[T:abcdefghijklmnopqrstuvwxyz|Task A]] and [[T:abcdefghijklmnopqrstuvwx12|Task B]]" />
    );
    expect(screen.getByText('Task A')).toBeInTheDocument();
    expect(screen.getByText('Task B')).toBeInTheDocument();
  });

  // --- Mixed rich content ---

  it('renders a comment with all content types together', () => {
    const { container } = renderWithTheme(
      <CommentContent content="@drew see [[abcdefghijklmnopqrstuvwxyz|My Note]] and [[T:abcdefghijklmnopqrstuvwxyz|My Task]] :smile: https://example.com" />
    );
    expect(screen.getByText('@drew')).toBeInTheDocument();
    expect(screen.getByText('My Note')).toBeInTheDocument();
    expect(screen.getByText('My Task')).toBeInTheDocument();
    expect(container.textContent).toContain('😊');
    expect(screen.getByRole('link')).toBeInTheDocument();
  });
});

describe('CommentContent link context menu (GH #43)', () => {
  const windowApi = {
    openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      ...(window as unknown as { electronAPI: object }).electronAPI,
      window: windowApi,
    };
  });

  it('offers Open for a note chip when onOpenNote is given, with the heading', () => {
    const onOpenNote = jest.fn();
    render(
      <CommentContent
        content="[[abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]"
        onOpenNote={onOpenNote}
      />
    );
    fireEvent.contextMenu(screen.getByText('My Note#Section'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', 'h_abcd1234');
  });

  it('offers Open for a task chip when onOpenTask is given', () => {
    const onOpenTask = jest.fn();
    render(
      <CommentContent content="[[T:abcdefghijklmnopqrstuvwxyz|Fix it]]" onOpenTask={onOpenTask} />
    );
    fireEvent.contextMenu(screen.getByText('Fix it'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onOpenTask).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('always offers new window, but not Open without a handler', () => {
    render(<CommentContent content="[[abcdefghijklmnopqrstuvwxyz|My Note]]" />);
    fireEvent.contextMenu(screen.getByText('My Note'));
    expect(screen.queryByRole('menuitem', { name: 'Open' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
    expect(windowApi.openNoteInNewWindow).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('opens a task in a new window from a task chip', () => {
    render(<CommentContent content="[[T:abcdefghijklmnopqrstuvwxyz|Fix it]]" />);
    fireEvent.contextMenu(screen.getByText('Fix it'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
    expect(windowApi.openTaskInNewWindow).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('makes chips keyboard-reachable and opens the menu with Shift+F10', () => {
    render(<CommentContent content="[[abcdefghijklmnopqrstuvwxyz|My Note]]" />);
    const chip = screen.getByText('My Note');
    expect(chip).toHaveAttribute('tabindex', '0');
    expect(chip).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.keyDown(chip, { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});

describe('CommentContent link click navigation (GH #67)', () => {
  it('navigates to the note on a single click, with the heading', () => {
    const onOpenNote = jest.fn();
    render(
      <CommentContent
        content="[[abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]"
        onOpenNote={onOpenNote}
      />
    );
    fireEvent.click(screen.getByText('My Note#Section'));
    expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', 'h_abcd1234');
  });

  it('navigates to the task on a single click', () => {
    const onOpenTask = jest.fn();
    render(
      <CommentContent content="[[T:abcdefghijklmnopqrstuvwxyz|Fix it]]" onOpenTask={onOpenTask} />
    );
    fireEvent.click(screen.getByText('Fix it'));
    expect(onOpenTask).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('does nothing on click when no open handler is given', () => {
    render(<CommentContent content="[[abcdefghijklmnopqrstuvwxyz|My Note]]" />);
    expect(() => {
      fireEvent.click(screen.getByText('My Note'));
    }).not.toThrow();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
