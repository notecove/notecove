/**
 * TDD tests for attachment context menu error handling (Bugs 1 + 2).
 *
 * Verifies that user-visible feedback (window.alert) is shown when:
 * - shell.openPath() resolves to a non-empty error string
 * - getFilePath / getPdfPath resolves to null (file missing)
 *
 * These tests are written BEFORE the fix and should fail initially.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PDFContextMenu, openPDFContextMenu } from '../PDFContextMenu';
import { FileAttachmentContextMenu, openFileContextMenu } from '../FileAttachmentContextMenu';

// ── mock window.electronAPI ────────────────────────────────────────────────

const mockGetPdfPath = jest.fn<Promise<string | null>, unknown[]>();
const mockShellOpenPath = jest.fn<Promise<string>, unknown[]>();
const mockGetFilePath = jest.fn<Promise<string | null>, unknown[]>();
const mockExportPdf = jest.fn<Promise<boolean>, unknown[]>();
const mockExportFile = jest.fn<Promise<boolean>, unknown[]>();
const mockForceReOcr = jest.fn<Promise<void>, unknown[]>();

beforeEach(() => {
  jest.clearAllMocks();
  (window as unknown as Record<string, unknown>)['electronAPI'] = {
    attachment: {
      getPdfPath: mockGetPdfPath,
      exportPdf: mockExportPdf,
      forceReOcr: mockForceReOcr,
      getFilePath: mockGetFilePath,
      exportFile: mockExportFile,
    },
    shell: {
      openPath: mockShellOpenPath,
    },
  };

  jest.spyOn(window, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ── helpers ────────────────────────────────────────────────────────────────

const PDF_ATTRS = {
  attachmentId: 'att-pdf-01',
  sdId: 'sd-01',
  filename: 'test.pdf',
  pageCount: 1,
};

const FILE_ATTRS = {
  attachmentId: 'att-file-01',
  sdId: 'sd-01',
  filename: 'doc.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  size: 2048,
};

function openPdfMenu() {
  act(() => {
    openPDFContextMenu({
      mouseX: 100,
      mouseY: 100,
      attrs: PDF_ATTRS,
      itemType: 'note',
      itemId: 'note-01',
      onUpdateAttrs: jest.fn(),
      onDelete: jest.fn(),
    });
  });
}

function openFileMenu() {
  act(() => {
    openFileContextMenu({
      mouseX: 100,
      mouseY: 100,
      attrs: FILE_ATTRS,
      itemType: 'note',
      itemId: 'note-01',
      onUpdateAttrs: jest.fn(),
      onDelete: jest.fn(),
    });
  });
}

// ── PDFContextMenu ─────────────────────────────────────────────────────────

describe('PDFContextMenu — error handling', () => {
  describe('Open in System Viewer — null path', () => {
    it('shows alert when getPdfPath returns null', async () => {
      mockGetPdfPath.mockResolvedValue(null);
      render(<PDFContextMenu />);
      openPdfMenu();

      const openItem = await screen.findByText('Open in System Viewer');
      fireEvent.click(openItem);

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('not found'));
      });
      expect(mockShellOpenPath).not.toHaveBeenCalled();
    });
  });

  describe('Open in System Viewer — shell.openPath error', () => {
    it('shows alert when shell.openPath resolves with a non-empty error string', async () => {
      mockGetPdfPath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-pdf-01.pdf');
      mockShellOpenPath.mockResolvedValue('No application registered for this file type.');
      render(<PDFContextMenu />);
      openPdfMenu();

      const openItem = await screen.findByText('Open in System Viewer');
      fireEvent.click(openItem);

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(
          expect.stringContaining('No application registered for this file type.')
        );
      });
    });

    it('does NOT show alert when shell.openPath succeeds (empty string)', async () => {
      mockGetPdfPath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-pdf-01.pdf');
      mockShellOpenPath.mockResolvedValue('');
      render(<PDFContextMenu />);
      openPdfMenu();

      const openItem = await screen.findByText('Open in System Viewer');
      fireEvent.click(openItem);

      // Allow all async work to complete
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      expect(window.alert).not.toHaveBeenCalled();
    });
  });
});

// ── FileAttachmentContextMenu ──────────────────────────────────────────────

describe('FileAttachmentContextMenu — error handling', () => {
  describe('Open with System App — null path', () => {
    it('shows alert when getFilePath returns null', async () => {
      mockGetFilePath.mockResolvedValue(null);
      render(<FileAttachmentContextMenu />);
      openFileMenu();

      const openItem = await screen.findByText('Open with System App');
      fireEvent.click(openItem);

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('not found'));
      });
      expect(mockShellOpenPath).not.toHaveBeenCalled();
    });
  });

  describe('Open with System App — shell.openPath error', () => {
    it('shows alert when shell.openPath resolves with a non-empty error string', async () => {
      mockGetFilePath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-file-01.docx');
      mockShellOpenPath.mockResolvedValue('The file could not be opened by any application.');
      render(<FileAttachmentContextMenu />);
      openFileMenu();

      const openItem = await screen.findByText('Open with System App');
      fireEvent.click(openItem);

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(
          expect.stringContaining('The file could not be opened by any application.')
        );
      });
    });

    it('does NOT show alert when shell.openPath succeeds (empty string)', async () => {
      mockGetFilePath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-file-01.docx');
      mockShellOpenPath.mockResolvedValue('');
      render(<FileAttachmentContextMenu />);
      openFileMenu();

      const openItem = await screen.findByText('Open with System App');
      fireEvent.click(openItem);

      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      expect(window.alert).not.toHaveBeenCalled();
    });
  });
});
