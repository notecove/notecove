/**
 * AttachmentsPanel Error Surfacing Tests (Finding #7)
 *
 * Failed load/open/export operations previously only logged to the console
 * and left the user with no indication anything went wrong.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AttachmentsPanel } from '../AttachmentsPanel';

const mockListAttachments = jest.fn();
const mockGetFilePath = jest.fn();
const mockExportFile = jest.fn();

const mockElectronAPI = {
  attachment: {
    listAttachments: mockListAttachments,
    getPdfPath: jest.fn(),
    getVideoPath: jest.fn(),
    getFilePath: mockGetFilePath,
    exportPdf: jest.fn(),
    exportVideo: jest.fn(),
    exportFile: mockExportFile,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;
});

function makeAttachment(id: string, filename: string) {
  return {
    id,
    sdId: 'sd-1',
    itemId: 'item-1',
    filename,
    mimeType: 'application/octet-stream',
    type: 'file',
    size: 1234,
    created: Date.now(),
    deletedAt: null,
    width: null,
    height: null,
    pageCount: null,
    pdfTitle: null,
    pdfAuthor: null,
    duration: null,
    codec: null,
  };
}

describe('AttachmentsPanel error surfacing', () => {
  it('shows an inline error when loading attachments fails', async () => {
    mockListAttachments.mockRejectedValue(new Error('disk error'));

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText(/couldn't load attachments/i)).toBeInTheDocument();
    });
  });

  it('shows an inline error when opening an attachment fails', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'doc.txt')]);
    mockGetFilePath.mockRejectedValue(new Error('not found'));

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('doc.txt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Open doc.txt'));

    await waitFor(() => {
      expect(screen.getByText(/couldn't open/i)).toBeInTheDocument();
    });
  });

  it('shows an inline error when exporting an attachment fails', async () => {
    mockListAttachments.mockResolvedValue([makeAttachment('att-1', 'doc.txt')]);
    mockExportFile.mockRejectedValue(new Error('disk full'));

    render(<AttachmentsPanel itemType="note" itemId="note-1" sdId="sd-1" onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('doc.txt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Export doc.txt'));

    await waitFor(() => {
      expect(screen.getByText(/couldn't export/i)).toBeInTheDocument();
    });
  });
});
