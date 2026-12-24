/**
 * SpeakerNotesWindow Component Tests
 */

import { render, screen, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SpeakerNotesWindow } from '../SpeakerNotesWindow';
import type { JSONContent } from '@tiptap/core';

// Mock TipTap — renders nodes as plain text so getByText works in jsdom
jest.mock('@tiptap/react', () => ({
  useEditor: jest.fn((opts: { content?: { content?: JSONContent[] } }) => ({
    isDestroyed: false,
    commands: { setContent: jest.fn() },
    _content: opts?.content,
  })),
  EditorContent: ({ editor }: { editor: { _content?: { content?: JSONContent[] } } | null }) => {
    if (!editor?._content?.content) return null;
    const texts: string[] = [];
    const collect = (nodes: JSONContent[]): void => {
      for (const n of nodes) {
        if (n.type === 'text' && n.text) texts.push(n.text);
        if (n.content) collect(n.content);
      }
    };
    collect(editor._content.content);
    return <div data-testid="editor-content">{texts.join(' ')}</div>;
  },
}));
jest.mock('@tiptap/starter-kit', () => ({}));

// ─── Mock electronAPI ────────────────────────────────────────────────────────

let slideChangedListener: ((noteId: string, slideIndex: number) => void) | null = null;
const mockOnPresentationSlideChanged = jest.fn().mockImplementation((cb) => {
  slideChangedListener = cb;
  return () => {
    slideChangedListener = null;
  };
});
const mockGetPresentationCurrentSlide = jest.fn().mockResolvedValue(0);
const mockGetNotesForExport = jest.fn();

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    export: {
      getNotesForExport: mockGetNotesForExport,
    },
    window: {
      onPresentationSlideChanged: mockOnPresentationSlideChanged,
      getPresentationCurrentSlide: mockGetPresentationCurrentSlide,
    },
  },
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeContentWithSpeakerNotes(
  slides: { title: string; body?: string; speakerNotes?: string }[]
): JSONContent {
  const nodes: JSONContent[] = [];
  for (const slide of slides) {
    nodes.push({
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: slide.title }],
    });
    if (slide.body) {
      nodes.push({
        type: 'paragraph',
        content: [{ type: 'text', text: slide.body }],
      });
    }
    if (slide.speakerNotes) {
      nodes.push({
        type: 'paragraph',
        content: [{ type: 'text', text: `:::speaker ${slide.speakerNotes} :::` }],
      });
    }
  }
  return { type: 'doc', content: nodes };
}

function makeNote(content: JSONContent) {
  return { id: 'note-1', title: 'My Note', content };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('SpeakerNotesWindow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    slideChangedListener = null;
    mockOnPresentationSlideChanged.mockImplementation((cb) => {
      slideChangedListener = cb;
      return () => {
        slideChangedListener = null;
      };
    });
    mockGetPresentationCurrentSlide.mockResolvedValue(0);
  });

  it('shows loading state initially', () => {
    mockGetNotesForExport.mockReturnValue(new Promise(() => {}));
    render(<SpeakerNotesWindow noteId="note-1" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows speaker notes for initial slide', async () => {
    const content = makeContentWithSpeakerNotes([
      { title: 'Intro', speakerNotes: 'Welcome everyone to the talk.' },
      { title: 'Slide 2', speakerNotes: 'Different notes here.' },
    ]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() =>
      expect(screen.getByText('Welcome everyone to the talk.')).toBeInTheDocument()
    );
  });

  it('shows "(no speaker notes)" when slide has no notes', async () => {
    const content = makeContentWithSpeakerNotes([{ title: 'Slide 1' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText(/no speaker notes/i)).toBeInTheDocument());
  });

  it('shows current slide title', async () => {
    const content = makeContentWithSpeakerNotes([{ title: 'My Slide Title' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('My Slide Title')).toBeInTheDocument());
  });

  it('updates when slide changes via IPC', async () => {
    const content = makeContentWithSpeakerNotes([
      { title: 'Slide 1', speakerNotes: 'Notes for slide 1' },
      { title: 'Slide 2', speakerNotes: 'Notes for slide 2' },
    ]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Notes for slide 1')).toBeInTheDocument());

    act(() => {
      slideChangedListener?.('note-1', 1);
    });

    expect(screen.getByText('Notes for slide 2')).toBeInTheDocument();
  });

  it('ignores IPC events for different noteIds', async () => {
    const content = makeContentWithSpeakerNotes([
      { title: 'Slide 1', speakerNotes: 'Notes for slide 1' },
      { title: 'Slide 2', speakerNotes: 'Notes for slide 2' },
    ]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Notes for slide 1')).toBeInTheDocument());

    act(() => {
      slideChangedListener?.('note-other', 1); // different noteId
    });

    // Should still show slide 1 notes
    expect(screen.getByText('Notes for slide 1')).toBeInTheDocument();
  });

  it('uses getPresentationCurrentSlide on mount to sync state', async () => {
    mockGetPresentationCurrentSlide.mockResolvedValue(1); // start at slide 2
    const content = makeContentWithSpeakerNotes([
      { title: 'Slide 1', speakerNotes: 'Notes for slide 1' },
      { title: 'Slide 2', speakerNotes: 'Notes for slide 2' },
    ]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<SpeakerNotesWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Notes for slide 2')).toBeInTheDocument());
  });
});
