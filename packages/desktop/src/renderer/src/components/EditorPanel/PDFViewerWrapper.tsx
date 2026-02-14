/**
 * PDFViewerWrapper - Modal PDF viewer for editor
 *
 * Displays PDFs in a modal dialog with:
 * - Page navigation controls
 * - Zoom controls
 * - Close button
 * - Keyboard shortcuts (Escape to close)
 *
 * @see plans/task-attachments/PLAN.md Phase 2.4, 2.5
 */

import { useState, useEffect, useCallback } from 'react';
import { PDFViewer } from '../PDFViewer';

/** Event data for opening PDF viewer */
export interface PDFViewerOpenEvent {
  attachmentId: string;
  sdId: string;
  itemType: 'note' | 'task';
  itemId: string;
  filename?: string;
}

/** Custom event name for opening PDF viewer */
export const PDF_VIEWER_OPEN_EVENT = 'notecove:pdf:open';

/**
 * Dispatch event to open PDF viewer
 */
export function openPDFViewer(data: PDFViewerOpenEvent): void {
  const event = new CustomEvent(PDF_VIEWER_OPEN_EVENT, { detail: data });
  window.dispatchEvent(event);
}

/**
 * PDFViewerWrapper component
 */
export function PDFViewerWrapper(): React.JSX.Element | null {
  const [isOpen, setIsOpen] = useState(false);
  const [currentPDF, setCurrentPDF] = useState<PDFViewerOpenEvent | null>(null);
  const [pdfPath, setPdfPath] = useState<string | null>(null);

  // Handle open event
  useEffect(() => {
    const handleOpen = (e: Event) => {
      const data = (e as CustomEvent<PDFViewerOpenEvent>).detail;
      setCurrentPDF(data);
      setIsOpen(true);
    };

    window.addEventListener(PDF_VIEWER_OPEN_EVENT, handleOpen);
    return () => {
      window.removeEventListener(PDF_VIEWER_OPEN_EVENT, handleOpen);
    };
  }, []);

  // Load PDF path when currentPDF changes
  useEffect(() => {
    if (!currentPDF) {
      setPdfPath(null);
      return;
    }

    void (async () => {
      try {
        const path = await window.electronAPI.attachment.getPdfPath(
          currentPDF.itemType,
          currentPDF.itemId,
          currentPDF.sdId,
          currentPDF.attachmentId
        );
        setPdfPath(path);
      } catch (error) {
        console.error('[PDFViewerWrapper] Failed to load PDF path:', error);
        setPdfPath(null);
      }
    })();
  }, [currentPDF]);

  // Close PDF viewer
  const close = useCallback(() => {
    setIsOpen(false);
    setPdfPath(null);
    setCurrentPDF(null);
  }, []);

  if (!isOpen || !currentPDF) {
    return null;
  }

  return (
    <PDFViewer
      open={isOpen}
      onClose={close}
      file={pdfPath}
      title={currentPDF.filename || 'PDF Document'}
    />
  );
}
