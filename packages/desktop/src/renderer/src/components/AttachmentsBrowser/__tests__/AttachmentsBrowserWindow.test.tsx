/**
 * Tests for AttachmentsBrowserWindow
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent, act, waitFor, within, configure } from '@testing-library/react';
import { AttachmentsBrowserWindow } from '../AttachmentsBrowserWindow';

// The full suite runs ~500 files in parallel; MUI renders get slow enough under that load to
// blow the 5s test / 1s waitFor defaults (these pass in ~10s on an idle machine).
jest.setTimeout(30000);
configure({ asyncUtilTimeout: 5000 });

const mockSearch = jest.fn();
const mockSdList = jest.fn();
const mockThumbnailGetDataUrl = jest.fn();
const mockImageGetDataUrl = jest.fn();
const mockPdfThumb = jest.fn();
const mockVideoThumb = jest.fn();
const mockOpenOwner = jest.fn();
const mockShellOpenPath = jest.fn();
const mockImageOpenExternal = jest.fn();
const mockImageSaveAs = jest.fn();
const mockGetPdfPath = jest.fn();
const mockGetVideoPath = jest.fn();
const mockGetFilePath = jest.fn();
const mockExportPdf = jest.fn();
const mockExportVideo = jest.fn();
const mockExportFile = jest.fn();
const mockImageThumb = jest.fn();
const mockMediaPathNote = jest.fn();
const mockMediaPathTask = jest.fn();
const mockExportImage = jest.fn();

type Observer = { callback: IntersectionObserverCallback; elements: Set<Element> };
let observers: Observer[] = [];

class MockIntersectionObserver {
  private readonly entry: Observer;
  constructor(callback: IntersectionObserverCallback) {
    this.entry = { callback, elements: new Set() };
    observers.push(this.entry);
  }
  observe(el: Element): void {
    this.entry.elements.add(el);
  }
  unobserve(el: Element): void {
    this.entry.elements.delete(el);
  }
  disconnect(): void {
    this.entry.elements.clear();
  }
}

/** Report every currently observed element as visible. */
function makeAllVisible(): void {
  act(() => {
    for (const o of observers) {
      const entries = [...o.elements].map(
        (target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry
      );
      if (entries.length > 0) o.callback(entries, {} as IntersectionObserver);
    }
  });
}

function makeItem(over: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    sdId: 'sd-1',
    itemId: 'note-1',
    filename: 'photo.jpg',
    mimeType: 'image/jpeg',
    type: 'image',
    size: 2048,
    created: 1700000000000,
    deletedAt: null,
    width: null,
    height: null,
    pageCount: null,
    pdfTitle: null,
    pdfAuthor: null,
    duration: null,
    codec: null,
    sdName: 'Work',
    ownerTitle: 'My Note',
    ownerType: 'note',
    ...over,
  };
}

function lastQuery(): Record<string, unknown> {
  const calls = mockSearch.mock.calls;
  return calls[calls.length - 1]![0] as Record<string, unknown>;
}

async function renderLoaded(
  items = [makeItem(), makeItem({ id: 'a2', filename: 'report.pdf', type: 'pdf' })]
) {
  mockSearch.mockResolvedValue({ items, total: items.length });
  render(<AttachmentsBrowserWindow />);
  await screen.findByText(items[0]!.filename as string);
}

beforeEach(() => {
  jest.clearAllMocks();
  observers = [];
  (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver =
    MockIntersectionObserver;
  mockSdList.mockResolvedValue([
    { id: 'sd-1', name: 'Work', path: '/w', uuid: 'u1', isActive: true },
    { id: 'sd-2', name: 'Home', path: '/h', uuid: 'u2', isActive: false },
  ]);
  mockThumbnailGetDataUrl.mockResolvedValue('data:image/jpeg;base64,IMG');
  mockImageGetDataUrl.mockResolvedValue(null);
  mockPdfThumb.mockResolvedValue('data:image/jpeg;base64,PDF');
  mockVideoThumb.mockResolvedValue('data:image/jpeg;base64,VID');
  mockOpenOwner.mockResolvedValue({ success: true });
  mockShellOpenPath.mockResolvedValue('');
  mockImageOpenExternal.mockResolvedValue(undefined);
  mockImageSaveAs.mockResolvedValue('/x');
  // Default: no media file, so images fall back to the legacy `images` APIs
  mockImageThumb.mockRejectedValue(new Error('Image file not found'));
  mockMediaPathNote.mockResolvedValue(null);
  mockMediaPathTask.mockResolvedValue(null);
  mockExportImage.mockRejectedValue(new Error('Image file not found'));
  mockGetPdfPath.mockResolvedValue('/sd/a.pdf');
  mockGetVideoPath.mockResolvedValue('/sd/a.mp4');
  mockGetFilePath.mockResolvedValue('/sd/a.zip');
  mockExportPdf.mockResolvedValue(true);
  mockExportVideo.mockResolvedValue(true);
  mockExportFile.mockResolvedValue(true);
  Object.defineProperty(window, 'electronAPI', {
    writable: true,
    configurable: true,
    value: {
      attachmentBrowser: {
        search: mockSearch,
        openOwner: mockOpenOwner,
        exportImage: mockExportImage,
        getImageThumbnail: mockImageThumb,
      },
      media: {
        getPathForNote: mockMediaPathNote,
        getPathForTask: mockMediaPathTask,
      },
      shell: { openPath: mockShellOpenPath },
      sd: { list: mockSdList },
      thumbnail: { getDataUrl: mockThumbnailGetDataUrl },
      image: {
        getDataUrl: mockImageGetDataUrl,
        openExternal: mockImageOpenExternal,
        saveAs: mockImageSaveAs,
      },
      attachment: {
        getPdfPath: mockGetPdfPath,
        getVideoPath: mockGetVideoPath,
        getFilePath: mockGetFilePath,
        exportPdf: mockExportPdf,
        exportVideo: mockExportVideo,
        exportFile: mockExportFile,
        getThumbnailDataUrl: mockPdfThumb,
        getVideoThumbnailDataUrl: mockVideoThumb,
      },
    },
  });
});

describe('listing', () => {
  it('shows attachments with their SD name', async () => {
    await renderLoaded();
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
    expect(screen.getAllByText(/Work/).length).toBeGreaterThan(0);
  });

  it('defaults to newest-first and a page size of 60', async () => {
    await renderLoaded();
    expect(lastQuery()).toMatchObject({ sortBy: 'created', sortDir: 'desc', limit: 60, offset: 0 });
  });

  it('shows an empty state when there are no attachments', async () => {
    mockSearch.mockResolvedValue({ items: [], total: 0 });
    render(<AttachmentsBrowserWindow />);
    expect(await screen.findByText('No attachments found')).toBeInTheDocument();
  });

  it('shows an error message when the search fails', async () => {
    mockSearch.mockRejectedValue(new Error('boom'));
    render(<AttachmentsBrowserWindow />);
    expect(await screen.findByText(/failed to load attachments/i)).toBeInTheDocument();
  });
});

describe('view toggle', () => {
  it('shows a thumbnail grid by default and switches to a list', async () => {
    await renderLoaded();
    expect(screen.getAllByTestId('attachment-card')).toHaveLength(2);
    expect(screen.queryAllByTestId('attachment-row')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getAllByTestId('attachment-row')).toHaveLength(2);
    expect(screen.queryAllByTestId('attachment-card')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(screen.getAllByTestId('attachment-card')).toHaveLength(2);
  });

  it('does not re-query when toggling the view', async () => {
    await renderLoaded();
    const calls = mockSearch.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(mockSearch.mock.calls.length).toBe(calls);
  });
});

describe('search', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('debounces typing into a single query', async () => {
    mockSearch.mockResolvedValue({ items: [makeItem()], total: 1 });
    render(<AttachmentsBrowserWindow />);
    await act(async () => {
      await Promise.resolve();
    });
    const initialCalls = mockSearch.mock.calls.length;

    const box = screen.getByPlaceholderText('Search attachments');
    fireEvent.change(box, { target: { value: 'inv' } });
    fireEvent.change(box, { target: { value: 'invoice' } });
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(mockSearch.mock.calls.length).toBe(initialCalls);

    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(mockSearch.mock.calls.length).toBe(initialCalls + 1);
    expect(lastQuery()).toMatchObject({ search: 'invoice', offset: 0 });
  });

  it('explains when a search matches nothing', async () => {
    mockSearch.mockResolvedValue({ items: [makeItem()], total: 1 });
    render(<AttachmentsBrowserWindow />);
    await act(async () => {
      await Promise.resolve();
    });
    mockSearch.mockResolvedValue({ items: [], total: 0 });
    fireEvent.change(screen.getByPlaceholderText('Search attachments'), {
      target: { value: 'zzz' },
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByText('No attachments match your search')).toBeInTheDocument();
  });
});

describe('filters and sort', () => {
  it('filters by type, toggling off again', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'PDFs' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ types: ['pdf'], offset: 0 }));

    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    await waitFor(() =>
      expect(lastQuery()['types']).toEqual(expect.arrayContaining(['pdf', 'image']))
    );

    fireEvent.click(screen.getByRole('button', { name: 'PDFs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    await waitFor(() => expect(lastQuery()['types']).toBeUndefined());
  });

  it('filters by storage directory, listing every SD by name', async () => {
    await renderLoaded();
    const select = await screen.findByLabelText('Storage directory');
    expect(within(select).getByText('Home')).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'sd-2' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ sdId: 'sd-2' }));

    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(lastQuery()['sdId']).toBeUndefined());
  });

  it.each([
    ['Name', 'name'],
    ['Size', 'size'],
    ['Type', 'type'],
    ['Date', 'created'],
  ])('sorts by %s', async (label, sortBy) => {
    await renderLoaded();
    const select = screen.getByLabelText('Sort by');
    fireEvent.change(select, { target: { value: sortBy } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortBy }));
    expect(within(select).getByText(label)).toBeInTheDocument();
  });

  it('toggles sort direction', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Sort ascending' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortDir: 'asc' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort descending' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortDir: 'desc' }));
  });
});

describe('incremental loading', () => {
  it('loads the next page and appends it', async () => {
    const page1 = Array.from({ length: 60 }, (_, i) =>
      makeItem({ id: `a${i}`, filename: `f${i}.jpg` })
    );
    const page2 = [makeItem({ id: 'b0', filename: 'later.jpg' })];
    mockSearch.mockResolvedValueOnce({ items: page1, total: 61 });
    render(<AttachmentsBrowserWindow />);
    await screen.findByText('f0.jpg');

    mockSearch.mockResolvedValueOnce({ items: page2, total: 61 });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('later.jpg')).toBeInTheDocument();
    expect(lastQuery()).toMatchObject({ offset: 60 });
    expect(screen.getByText('f0.jpg')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('does not offer Load more when everything is loaded', async () => {
    await renderLoaded();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('ignores a stale response that arrives after a newer query', async () => {
    mockSearch.mockResolvedValueOnce({ items: [makeItem()], total: 1 });
    render(<AttachmentsBrowserWindow />);
    await screen.findByText('photo.jpg');

    let resolveSlow: (v: unknown) => void = () => undefined;
    mockSearch.mockImplementationOnce(() => new Promise((r) => (resolveSlow = r)));
    fireEvent.click(screen.getByRole('button', { name: 'PDFs' }));
    mockSearch.mockResolvedValueOnce({
      items: [makeItem({ id: 'n', filename: 'new.pdf', type: 'pdf' })],
      total: 1,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }));
    await screen.findByText('new.pdf');

    await act(async () => {
      resolveSlow({ items: [makeItem({ id: 'o', filename: 'old.pdf' })], total: 1 });
    });
    expect(screen.queryByText('old.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('new.pdf')).toBeInTheDocument();
  });
});

describe('lazy thumbnails', () => {
  it('requests no thumbnails until items become visible', async () => {
    await renderLoaded();
    expect(mockThumbnailGetDataUrl).not.toHaveBeenCalled();
    expect(mockPdfThumb).not.toHaveBeenCalled();

    makeAllVisible();
    await waitFor(() => expect(mockThumbnailGetDataUrl).toHaveBeenCalledWith('sd-1', 'a1'));
    expect(mockPdfThumb).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'a2');
  });

  it('requests each thumbnail only once', async () => {
    await renderLoaded();
    makeAllVisible();
    makeAllVisible();
    await waitFor(() => expect(mockPdfThumb).toHaveBeenCalledTimes(1));
    expect(mockThumbnailGetDataUrl).toHaveBeenCalledTimes(1);
  });

  it('renders the returned thumbnail', async () => {
    await renderLoaded([makeItem({ id: 'p', filename: 'doc.pdf', type: 'pdf' })]);
    makeAllVisible();
    const img = await screen.findByRole('img', { name: 'doc.pdf' });
    expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,PDF');
  });

  it('uses the video thumbnail API for videos', async () => {
    await renderLoaded([makeItem({ id: 'v', filename: 'clip.mp4', type: 'video' })]);
    makeAllVisible();
    await waitFor(() => expect(mockVideoThumb).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'v'));
  });

  it('falls back to the full image when an image has no thumbnail', async () => {
    mockThumbnailGetDataUrl.mockResolvedValue(null);
    mockImageGetDataUrl.mockResolvedValue('data:image/png;base64,FULL');
    await renderLoaded();
    makeAllVisible();
    const img = await screen.findByRole('img', { name: 'photo.jpg' });
    expect(img).toHaveAttribute('src', 'data:image/png;base64,FULL');
  });

  it('renders media-stored images from the downscaled thumbnail API', async () => {
    mockImageThumb.mockResolvedValue('data:image/jpeg;base64,MEDIA');
    await renderLoaded();
    makeAllVisible();
    const img = await screen.findByRole('img', { name: 'photo.jpg' });
    expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,MEDIA');
    expect(mockImageThumb).toHaveBeenCalledWith('a1');
    expect(mockThumbnailGetDataUrl).not.toHaveBeenCalled();
  });

  it('keeps the icon when a media image cannot be decoded (null thumbnail)', async () => {
    mockImageThumb.mockResolvedValue(null);
    await renderLoaded();
    makeAllVisible();
    await waitFor(() => expect(mockImageThumb).toHaveBeenCalled());
    expect(screen.queryByRole('img', { name: 'photo.jpg' })).not.toBeInTheDocument();
    expect(mockImageGetDataUrl).not.toHaveBeenCalled();
  });

  it('does not request thumbnails for generic files or ownerless attachments', async () => {
    await renderLoaded([
      makeItem({ id: 'f', filename: 'data.zip', type: 'file' }),
      makeItem({ id: 'o', filename: 'orphan.pdf', type: 'pdf', itemId: null, ownerTitle: null }),
    ]);
    makeAllVisible();
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPdfThumb).not.toHaveBeenCalled();
    expect(mockVideoThumb).not.toHaveBeenCalled();
    expect(mockThumbnailGetDataUrl).not.toHaveBeenCalled();
  });

  it('keeps showing an icon when thumbnail loading throws', async () => {
    mockPdfThumb.mockRejectedValue(new Error('nope'));
    await renderLoaded([makeItem({ id: 'p', filename: 'doc.pdf', type: 'pdf' })]);
    makeAllVisible();
    await waitFor(() => expect(mockPdfThumb).toHaveBeenCalled());
    expect(screen.getByText('doc.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'doc.pdf' })).not.toBeInTheDocument();
  });
});

describe('AttachmentsBrowserWindow item actions', () => {
  const card = (name: string) =>
    within(screen.getByTitle(name).closest('[data-testid]') as HTMLElement);

  it('jumps to the owner of an attachment', async () => {
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Show owner' }));
    await waitFor(() => expect(mockOpenOwner).toHaveBeenCalledWith('note-1'));
  });

  it('disables jump (and says Unknown owner) when the attachment has no owner', async () => {
    await renderLoaded([makeItem({ itemId: null, ownerTitle: null, ownerType: null })]);
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getByRole('button', { name: 'Show owner' })).toBeDisabled();
    expect(screen.getByText('Unknown owner')).toBeInTheDocument();
  });

  it('disables jump when the owner is not known locally', async () => {
    await renderLoaded([makeItem({ ownerTitle: null, ownerType: null })]);
    expect(screen.getByRole('button', { name: 'Show owner' })).toBeDisabled();
  });

  it('opens an image externally by sd and id', async () => {
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(mockImageOpenExternal).toHaveBeenCalledWith('sd-1', 'a1'));
  });

  it('opens a media-stored image from its media path, not the legacy API', async () => {
    mockMediaPathNote.mockResolvedValue('/sd/media/a1.jpg');
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(mockShellOpenPath).toHaveBeenCalledWith('/sd/media/a1.jpg'));
    expect(mockMediaPathNote).toHaveBeenCalledWith('sd-1', 'note-1', 'a1', 'image/jpeg');
    expect(mockImageOpenExternal).not.toHaveBeenCalled();
  });

  it('opens a task-owned media image through the task media path', async () => {
    mockMediaPathTask.mockResolvedValue('/sd/media/t.jpg');
    await renderLoaded([makeItem({ ownerType: 'task' })]);
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(mockShellOpenPath).toHaveBeenCalledWith('/sd/media/t.jpg'));
  });

  it.each([
    ['pdf', mockGetPdfPath, '/sd/a.pdf'],
    ['video', mockGetVideoPath, '/sd/a.mp4'],
    ['file', mockGetFilePath, '/sd/a.zip'],
  ] as const)('opens a %s via its resolved path in the default app', async (type, getPath, p) => {
    await renderLoaded([makeItem({ id: 'z', filename: 'thing', type, ownerType: 'task' })]);
    fireEvent.click(card('thing').getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(mockShellOpenPath).toHaveBeenCalledWith(p));
    expect(getPath).toHaveBeenCalledWith('task', 'note-1', 'sd-1', 'z');
  });

  it('does not open when the path cannot be resolved', async () => {
    mockGetPdfPath.mockResolvedValue(null);
    await renderLoaded([makeItem({ id: 'z', filename: 'thing', type: 'pdf' })]);
    fireEvent.click(card('thing').getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(mockGetPdfPath).toHaveBeenCalled());
    expect(mockShellOpenPath).not.toHaveBeenCalled();
    expect(await screen.findByText('File not available on this device')).toBeInTheDocument();
  });

  it('tells the user when an export target file is not available, without opening a dialog', async () => {
    mockGetPdfPath.mockResolvedValue(null);
    await renderLoaded([makeItem({ id: 'z', filename: 'thing', type: 'pdf' })]);
    fireEvent.click(card('thing').getByRole('button', { name: 'Export' }));
    expect(await screen.findByText('File not available on this device')).toBeInTheDocument();
    expect(mockExportPdf).not.toHaveBeenCalled();
  });

  it('exports a media-stored image through attachmentBrowser.exportImage', async () => {
    mockExportImage.mockResolvedValue('/out/photo.jpg');
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(mockExportImage).toHaveBeenCalledWith('a1'));
    expect(mockImageSaveAs).not.toHaveBeenCalled();
  });

  it('does not fall back to the legacy export when the dialog was cancelled', async () => {
    mockExportImage.mockResolvedValue(null);
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(mockExportImage).toHaveBeenCalled());
    expect(mockImageSaveAs).not.toHaveBeenCalled();
  });

  it('exports a legacy image (no media file) with image.saveAs', async () => {
    await renderLoaded();
    fireEvent.click(card('photo.jpg').getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(mockImageSaveAs).toHaveBeenCalledWith('sd-1', 'a1'));
  });

  it.each([
    ['pdf', mockExportPdf],
    ['video', mockExportVideo],
    ['file', mockExportFile],
  ] as const)('exports a %s with its dedicated handler using the owner type', async (type, fn) => {
    await renderLoaded([makeItem({ id: 'z', filename: 'thing', type, ownerType: 'task' })]);
    fireEvent.click(card('thing').getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(fn).toHaveBeenCalledWith('task', 'note-1', 'sd-1', 'z'));
  });

  it('disables open and export for non-image attachments without an owner', async () => {
    await renderLoaded([
      makeItem({
        id: 'z',
        filename: 'thing',
        type: 'pdf',
        itemId: null,
        ownerTitle: null,
        ownerType: null,
      }),
    ]);
    const c = card('thing');
    expect(c.getByRole('button', { name: 'Open' })).toBeDisabled();
    expect(c.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('offers actions in list view too', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    const row = within(screen.getAllByTestId('attachment-row')[0]!);
    fireEvent.click(row.getByRole('button', { name: 'Show owner' }));
    await waitFor(() => expect(mockOpenOwner).toHaveBeenCalledWith('note-1'));
  });

  it('never offers reveal-in-folder or delete', async () => {
    await renderLoaded();
    expect(screen.queryByRole('button', { name: /reveal|show in (finder|folder)/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete|remove|trash/i })).toBeNull();
  });
});
