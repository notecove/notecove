/**
 * AttachmentsPanel Component Tests
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AttachmentsPanel } from '../AttachmentsPanel';

// ---- electronAPI mock -------------------------------------------------------

const mockListAttachments = jest.fn();
const mockGetPdfPath = jest.fn();
const mockGetVideoPath = jest.fn();
const mockGetFilePath = jest.fn();
const mockExportPdf = jest.fn();
const mockExportVideo = jest.fn();
const mockExportFile = jest.fn();

const mockElectronAPI = {
  attachment: {
    listAttachments: mockListAttachments,
    getPdfPath: mockGetPdfPath,
    getVideoPath: mockGetVideoPath,
    getFilePath: mockGetFilePath,
    exportPdf: mockExportPdf,
    exportVideo: mockExportVideo,
    exportFile: mockExportFile,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;
});

function makeAttachment(id: string, filename: string, type = 'image') {
  return {
    id,
    sdId: 'sd-1',
    itemId: 'item-1',
    filename,
    mimeType: 'image/png',
    type,
    size: 1234,
    created: Date.now(),
    deletedAt: null,
    width: 100,
    height: 100,
    pageCount: null,
    pdfTitle: null,
    pdfAuthor: null,
    duration: null,
    codec: null,
  };
}

/** Creates a controllable promise so a test can resolve it on demand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('AttachmentsPanel', () => {
  it('ignores a stale load response that resolves after a newer itemId change', async () => {
    const firstLoad = deferred<ReturnType<typeof makeAttachment>[]>();
    const secondLoad = deferred<ReturnType<typeof makeAttachment>[]>();
    mockListAttachments
      .mockReturnValueOnce(firstLoad.promise)
      .mockReturnValueOnce(secondLoad.promise);

    const { rerender } = render(
      <AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />
    );

    // Switch to a different item before the first request resolves.
    rerender(<AttachmentsPanel itemType="note" itemId="note-2" sdId="sd-1" onClose={() => {}} />);

    // The newer request resolves first...
    secondLoad.resolve([makeAttachment('att-2', 'second.png')]);
    await waitFor(() => {
      expect(screen.getByText('second.png')).toBeInTheDocument();
    });

    // ...then the stale first request resolves. It must NOT overwrite the
    // already-current results for note-2.
    firstLoad.resolve([makeAttachment('att-1', 'first.png')]);

    // Give any (incorrect) state update a chance to land before asserting.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    expect(screen.getByText('second.png')).toBeInTheDocument();
    expect(screen.queryByText('first.png')).not.toBeInTheDocument();
  });

  it('loads and displays attachments for the current item', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'photo.png')]);

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('photo.png')).toBeInTheDocument();
    });
    expect(mockListAttachments).toHaveBeenCalledWith('note', 'note-1', 'sd-1');
  });

  it('loads attachments for a task item using the task itemType', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'photo.png')]);

    render(<AttachmentsPanel itemType="task" itemId="task-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('photo.png')).toBeInTheDocument();
    });
    expect(mockListAttachments).toHaveBeenCalledWith('task', 'task-1', 'sd-1');
  });

  it('shows an empty state for a note with no attachments', async () => {
    mockListAttachments.mockResolvedValue([]);

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('No attachments for this note.')).toBeInTheDocument();
    });
  });

  it('shows an empty state for a task with no attachments', async () => {
    mockListAttachments.mockResolvedValue([]);

    render(<AttachmentsPanel itemType="task" itemId="task-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('No attachments for this task.')).toBeInTheDocument();
    });
  });

  it('routes open and export for a pdf attachment to the pdf-specific IPC methods', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'doc.pdf', 'pdf')]);
    mockGetPdfPath.mockResolvedValue('/tmp/doc.pdf');
    mockExportPdf.mockResolvedValue(undefined);

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('doc.pdf')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Open doc.pdf'));
    await waitFor(() => {
      expect(mockGetPdfPath).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    fireEvent.click(screen.getByLabelText('Export doc.pdf'));
    await waitFor(() => {
      expect(mockExportPdf).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    expect(mockGetVideoPath).not.toHaveBeenCalled();
    expect(mockGetFilePath).not.toHaveBeenCalled();
    expect(mockExportVideo).not.toHaveBeenCalled();
    expect(mockExportFile).not.toHaveBeenCalled();
  });

  it('routes open and export for a video attachment to the video-specific IPC methods', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'clip.mp4', 'video')]);
    mockGetVideoPath.mockResolvedValue('/tmp/clip.mp4');
    mockExportVideo.mockResolvedValue(undefined);

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('clip.mp4')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Open clip.mp4'));
    await waitFor(() => {
      expect(mockGetVideoPath).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    fireEvent.click(screen.getByLabelText('Export clip.mp4'));
    await waitFor(() => {
      expect(mockExportVideo).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    expect(mockGetPdfPath).not.toHaveBeenCalled();
    expect(mockGetFilePath).not.toHaveBeenCalled();
    expect(mockExportPdf).not.toHaveBeenCalled();
    expect(mockExportFile).not.toHaveBeenCalled();
  });

  it('routes open and export for a generic file attachment to the default IPC methods', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'notes.txt', 'file')]);
    mockGetFilePath.mockResolvedValue('/tmp/notes.txt');
    mockExportFile.mockResolvedValue(undefined);

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('notes.txt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Open notes.txt'));
    await waitFor(() => {
      expect(mockGetFilePath).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    fireEvent.click(screen.getByLabelText('Export notes.txt'));
    await waitFor(() => {
      expect(mockExportFile).toHaveBeenCalledWith('note', 'note-1', 'sd-1', 'att-1');
    });

    expect(mockGetPdfPath).not.toHaveBeenCalled();
    expect(mockGetVideoPath).not.toHaveBeenCalled();
    expect(mockExportPdf).not.toHaveBeenCalled();
    expect(mockExportVideo).not.toHaveBeenCalled();
  });
});
