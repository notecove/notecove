/**
 * Tests for HistoryDocRenderer link rendering.
 *
 * Verifies that task links ([[T:id|title]]) and inter-note links ([[noteId|title]])
 * are rendered as styled chips rather than raw [[...]] text.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistoryDocRenderer, type JSONContent } from '../HistoryDocRenderer';

// Minimal electronAPI mock — HistoryDocRenderer does not call IPC for text nodes,
// but HistoryImage/Video components do; mock to avoid "not a function" errors.
beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      image: { getDataUrl: jest.fn().mockResolvedValue(null) },
      attachment: { getVideoPath: jest.fn().mockResolvedValue(null) },
    },
    writable: true,
  });
});

// Valid IDs for link patterns:
// Task IDs: 22–26 alphanumeric chars (TASK_LINK_PATTERN)
// Note IDs: 26 lowercase alphanumeric chars (Base32, LINK_WITH_HEADING_PATTERN)
const TASK_ID = 'aaaaabbbbbcccccdddddeeeeef'; // 26 chars
const NOTE_ID = 'aaaaabbbbbcccccdddddeeeee1'; // 26 chars lowercase

function makeDoc(textContent: string): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: textContent }],
      },
    ],
  };
}

function makeDocWithMark(
  text: string,
  marks: { type: string; attrs?: Record<string, unknown> }[]
): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text, marks }],
      },
    ],
  };
}

describe('HistoryDocRenderer — plain text', () => {
  it('renders plain text unchanged', () => {
    render(<HistoryDocRenderer doc={makeDoc('Hello world')} noteId="test-note" />);
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });
});

const LIVE_TASK: import('../HistoryDocRenderer').TaskLinkData = {
  title: 'Fix the bug',
  stateColor: '#3B82F6',
  stateName: 'In Progress',
  slug: 'NOTE-aaa',
};

describe('HistoryDocRenderer — task links', () => {
  const taskLinkText = `[[T:${TASK_ID}|Fix the bug]]`;

  it('does not render raw [[ bracket syntax for task links', () => {
    render(
      <HistoryDocRenderer
        doc={makeDoc(taskLinkText)}
        noteId="test-note"
        taskData={new Map([[TASK_ID, LIVE_TASK]])}
      />
    );
    expect(screen.queryByText(/\[\[T:/)).not.toBeInTheDocument();
  });

  it('renders slug | stateName | title when live data is provided', () => {
    render(
      <HistoryDocRenderer
        doc={makeDoc(taskLinkText)}
        noteId="test-note"
        taskData={new Map([[TASK_ID, LIVE_TASK]])}
      />
    );
    expect(screen.getByText('NOTE-aaa | In Progress | Fix the bug')).toBeInTheDocument();
  });

  it('falls back to embedded title only when taskData has no entry for the id', () => {
    render(
      <HistoryDocRenderer doc={makeDoc(taskLinkText)} noteId="test-note" taskData={new Map()} />
    );
    expect(screen.getByText('Fix the bug')).toBeInTheDocument();
    expect(screen.queryByText(/\[\[T:/)).not.toBeInTheDocument();
  });

  it('uses live title from taskData when provided', () => {
    const liveData: import('../HistoryDocRenderer').TaskLinkData = {
      title: 'Live title from DB',
      stateColor: '#10B981',
      stateName: 'Done',
      slug: 'NOTE-aaa',
    };
    render(
      <HistoryDocRenderer
        doc={makeDoc(taskLinkText)}
        noteId="test-note"
        taskData={new Map([[TASK_ID, liveData]])}
      />
    );
    expect(screen.getByText('NOTE-aaa | Done | Live title from DB')).toBeInTheDocument();
  });

  it('renders task links embedded in surrounding text', () => {
    const mixedText = `Before [[T:${TASK_ID}|Fix the bug]] after`;
    render(<HistoryDocRenderer doc={makeDoc(mixedText)} noteId="test-note" taskData={new Map()} />);
    expect(screen.getByText(/Before/)).toBeInTheDocument();
    // Fallback: no live data, shows embedded title only
    expect(screen.getByText('Fix the bug')).toBeInTheDocument();
    expect(screen.getByText(/after/)).toBeInTheDocument();
    expect(screen.queryByText(/\[\[T:/)).not.toBeInTheDocument();
  });
});

describe('HistoryDocRenderer — note links', () => {
  const noteLinkText = `[[${NOTE_ID}|My Note]]`;

  it('does not render raw [[ bracket syntax for note links', () => {
    render(
      <HistoryDocRenderer
        doc={makeDoc(noteLinkText)}
        noteId="test-note"
        noteTitles={new Map([[NOTE_ID, 'My Note']])}
      />
    );
    // Should not show raw brackets
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\[\[/);
  });

  it('renders the note title as visible text', () => {
    render(
      <HistoryDocRenderer
        doc={makeDoc(noteLinkText)}
        noteId="test-note"
        noteTitles={new Map([[NOTE_ID, 'My Note']])}
      />
    );
    expect(screen.getByText('My Note')).toBeInTheDocument();
  });

  it('falls back to embedded title when noteTitles has no entry', () => {
    render(
      <HistoryDocRenderer doc={makeDoc(noteLinkText)} noteId="test-note" noteTitles={new Map()} />
    );
    expect(screen.getByText('My Note')).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\[\[/);
  });

  it('uses live title from noteTitles when provided', () => {
    render(
      <HistoryDocRenderer
        doc={makeDoc(noteLinkText)}
        noteId="test-note"
        noteTitles={new Map([[NOTE_ID, 'Renamed Note Title']])}
      />
    );
    expect(screen.getByText('Renamed Note Title')).toBeInTheDocument();
  });
});

describe('HistoryDocRenderer — web links (href mark)', () => {
  it('renders web links as anchor tags', () => {
    const doc = makeDocWithMark('Click here', [
      { type: 'link', attrs: { href: 'https://example.com' } },
    ]);
    render(<HistoryDocRenderer doc={doc} noteId="test-note" />);
    const link = screen.getByRole('link', { name: 'Click here' });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', 'https://example.com');
  });
});

describe('HistoryDocRenderer — task link with inline code in title', () => {
  it('renders a link split by a code mark as one chip with the code part as <code>', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: `[[T:${TASK_ID}|Review: ` },
            { type: 'text', text: 'meta tag --from', marks: [{ type: 'code' }] },
            { type: 'text', text: ' moves]]' },
          ],
        },
      ],
    };
    const { container } = render(<HistoryDocRenderer doc={doc} noteId="test-note" />);
    expect(container.textContent).not.toContain('[[T:');
    expect(container.querySelector('code')?.textContent).toBe('meta tag --from');
    expect(container.textContent).toContain('Review: meta tag --from moves');
  });
});
