/**
 * PresentationWindow Component Tests
 *
 * Tests slide parsing, navigation, keyboard handling, slide counter,
 * ESC toast, and IPC broadcasting.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PresentationWindow } from '../PresentationWindow';
import type { JSONContent } from '@tiptap/core';

// ─── Mock electronAPI ────────────────────────────────────────────────────────

const mockGetNotesForExport = jest.fn();
const mockPresentationSlideChanged = jest.fn().mockResolvedValue(undefined);
const mockOnPresentationSlideChanged = jest.fn().mockReturnValue(() => {});
const mockMediaGetByRef = jest.fn().mockResolvedValue(null);
const mockThumbnailGetDataUrl = jest.fn().mockResolvedValue(null);
const mockImageGetDataUrl = jest.fn().mockResolvedValue(null);
const mockTaskGet = jest.fn().mockResolvedValue(null);
const mockNoteGetMetadata = jest.fn().mockResolvedValue(null);
const mockOembedUnfurl = jest.fn().mockResolvedValue({ success: false });
const mockOembedGetFavicon = jest.fn().mockResolvedValue(null);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    export: {
      getNotesForExport: mockGetNotesForExport,
    },
    window: {
      presentationSlideChanged: mockPresentationSlideChanged,
      onPresentationSlideChanged: mockOnPresentationSlideChanged,
    },
    media: {
      getByRef: mockMediaGetByRef,
    },
    thumbnail: {
      getDataUrl: mockThumbnailGetDataUrl,
    },
    image: {
      getDataUrl: mockImageGetDataUrl,
    },
    task: {
      get: mockTaskGet,
    },
    note: {
      getMetadata: mockNoteGetMetadata,
    },
    oembed: {
      unfurl: mockOembedUnfurl,
      getFavicon: mockOembedGetFavicon,
    },
  },
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeContent(slides: { title: string; body?: string }[]): JSONContent {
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
  }
  return { type: 'doc', content: nodes };
}

function makeNote(content: JSONContent) {
  return { id: 'note-1', title: 'My Note', content };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('PresentationWindow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOnPresentationSlideChanged.mockReturnValue(() => {});
    mockMediaGetByRef.mockResolvedValue(null);
    mockThumbnailGetDataUrl.mockResolvedValue(null);
    mockImageGetDataUrl.mockResolvedValue(null);
    mockTaskGet.mockResolvedValue(null);
    mockNoteGetMetadata.mockResolvedValue(null);
    mockOembedUnfurl.mockResolvedValue({ success: false });
    mockOembedGetFavicon.mockResolvedValue(null);
  });

  it('shows loading state initially', () => {
    mockGetNotesForExport.mockReturnValue(new Promise(() => {})); // never resolves
    render(<PresentationWindow noteId="note-1" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows error when note not found', async () => {
    mockGetNotesForExport.mockResolvedValue([]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText(/note not found/i)).toBeInTheDocument());
  });

  it('renders first slide title after loading', async () => {
    const content = makeContent([{ title: 'Intro', body: 'Hello world' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Intro')).toBeInTheDocument());
  });

  it('renders slide body content', async () => {
    const content = makeContent([{ title: 'Slide 1', body: 'Body text here' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Body text here')).toBeInTheDocument());
  });

  it('shows slide count indicator', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }, { title: 'Slide 3' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 3')).toBeInTheDocument());
  });

  it('shows ESC toast on mount', async () => {
    const content = makeContent([{ title: 'Slide 1' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText(/press esc to exit/i)).toBeInTheDocument());
  });

  it('navigates to next slide on ArrowRight', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText('Slide 2')).toBeInTheDocument();
  });

  it('navigates to next slide on Space key', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Slide 1')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: ' ' });
    expect(screen.getByText('Slide 2')).toBeInTheDocument();
  });

  it('navigates to previous slide on ArrowLeft', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Slide 1')).toBeInTheDocument());

    // Go to slide 2 first
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('Slide 2')).toBeInTheDocument();

    // Go back to slide 1
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByText('Slide 1')).toBeInTheDocument();
  });

  it('does not go before first slide', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
  });

  it('does not go past last slide', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.keyDown(document, { key: 'ArrowRight' }); // attempt past last
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
  });

  it('broadcasts slide change via IPC when navigating', async () => {
    const content = makeContent([{ title: 'Slide 1' }, { title: 'Slide 2' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument());

    // Initial broadcast on load (slide 0)
    expect(mockPresentationSlideChanged).toHaveBeenCalledWith('note-1', 0);

    mockPresentationSlideChanged.mockClear();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(mockPresentationSlideChanged).toHaveBeenCalledWith('note-1', 1);
  });

  it('renders images from notecoveImage nodes after preloading', async () => {
    const dataUrl = 'data:image/png;base64,abc123';
    mockMediaGetByRef.mockResolvedValue({ dataUrl, mimeType: 'image/png', metadata: null });

    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Image Slide' }],
        },
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'img-1',
            sdId: 'sd-1',
            alt: 'Test image',
            caption: '',
            width: null,
            linkHref: null,
          },
        },
      ],
    };
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    const { container } = render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Image Slide')).toBeInTheDocument());

    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', dataUrl);
    expect(mockMediaGetByRef).toHaveBeenCalledWith('sd-1', 'img-1');
  });

  it('pre-fetches task data and renders task chip with live title', async () => {
    const taskId = 'abcdefghijklmnopqrstuvwxyz'; // 26-char base32
    mockTaskGet.mockResolvedValue({
      id: taskId,
      title: 'Live Task Title',
      stateColor: '#22c55e',
      stateName: 'Done',
    });

    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Task Slide' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[T:${taskId}|Old Title]]` }],
        },
      ],
    };
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Task Slide')).toBeInTheDocument());

    // task.get should have been called with the taskId
    expect(mockTaskGet).toHaveBeenCalledWith(taskId);
    // The chip should show the live title, not the embedded one
    expect(screen.getByText('Live Task Title')).toBeInTheDocument();
  });

  it('pre-fetches note metadata and renders note chip with live title', async () => {
    const noteId = 'abcdefghijklmnopqrstuvwxyz'; // 26-char base32
    mockNoteGetMetadata.mockResolvedValue({ title: 'Live Note Title' });

    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Note Link Slide' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[${noteId}|Old Note]]` }],
        },
      ],
    };
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    const { container } = render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Note Link Slide')).toBeInTheDocument());

    // note.getMetadata should have been called
    expect(mockNoteGetMetadata).toHaveBeenCalledWith(noteId);
    // The chip should show the live title
    const chip = container.querySelector('span');
    expect(chip?.textContent).toContain('Live Note Title');
  });

  it('pre-fetches oEmbed title for link chips and shows page title', async () => {
    const url = 'https://github.com/owner/repo';
    mockOembedUnfurl.mockResolvedValue({
      success: true,
      data: { type: 'link', version: '1.0', title: 'My GitHub Repo' },
    });

    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Link Slide' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: url,
              marks: [{ type: 'link', attrs: { href: url, displayMode: 'chip' } }],
            },
          ],
        },
      ],
    };
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Link Slide')).toBeInTheDocument());

    expect(mockOembedUnfurl).toHaveBeenCalledWith(url);
    expect(screen.getByText('My GitHub Repo')).toBeInTheDocument();
  });

  it('pre-fetches favicon for link chips and shows it in the chip', async () => {
    const url = 'https://github.com/owner/repo';
    mockOembedGetFavicon.mockResolvedValue('data:image/png;base64,favicondata');

    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Favicon Slide' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: url,
              marks: [{ type: 'link', attrs: { href: url, displayMode: 'chip' } }],
            },
          ],
        },
      ],
    };
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);

    const { container } = render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('Favicon Slide')).toBeInTheDocument());

    expect(mockOembedGetFavicon).toHaveBeenCalledWith('github.com');
    const img = container.querySelector('a img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'data:image/png;base64,favicondata');
  });

  it('updates slide counter label on navigation', async () => {
    const content = makeContent([{ title: 'Alpha' }, { title: 'Beta' }, { title: 'Gamma' }]);
    mockGetNotesForExport.mockResolvedValue([makeNote(content)]);
    render(<PresentationWindow noteId="note-1" />);
    await waitFor(() => expect(screen.getByText('1 / 3')).toBeInTheDocument());

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
  });
});
