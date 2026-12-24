/**
 * PDF Viewer Component
 *
 * Displays PDF files in a modal dialog with page navigation and zoom controls.
 * Phase 2.4: PDF Viewer Component
 */

import { useState, useCallback, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  IconButton,
  Box,
  Typography,
  CircularProgress,
  ButtonGroup,
} from '@mui/material';
import {
  Close as CloseIcon,
  ZoomIn as ZoomInIcon,
  ZoomOut as ZoomOutIcon,
  FitScreen as FitScreenIcon,
  NavigateBefore as PrevIcon,
  NavigateNext as NextIcon,
} from '@mui/icons-material';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
// Vite resolves this ?url import to the correct file:// path in the Electron bundle.
// Must NOT use a protocol-relative URL (//unpkg.com/...) as that resolves to
// file://unpkg.com/... in Electron's file:// context, which is invalid.
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PDFViewerProps {
  /** Whether the viewer is open */
  open: boolean;
  /** Callback when viewer is closed */
  onClose: () => void;
  /** PDF data as buffer or file path */
  file: Uint8Array | string | null;
  /** Optional title for the PDF */
  title?: string;
}

export function PDFViewer({ open, onClose, file, title }: PDFViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const onDocumentLoadSuccess = useCallback(({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
    setPageNumber(1);
    setLoading(false);
    setError(null);
  }, []);

  const onDocumentLoadError = useCallback((error: Error) => {
    console.error('[PDF Viewer] Failed to load PDF:', error);
    setError('Failed to load PDF');
    setLoading(false);
  }, []);

  const goToPrevPage = useCallback(() => {
    setPageNumber((prev) => Math.max(1, prev - 1));
  }, []);

  const goToNextPage = useCallback(() => {
    setPageNumber((prev) => Math.min(numPages, prev + 1));
  }, [numPages]);

  const zoomIn = useCallback(() => {
    setScale((prev) => Math.min(3.0, prev + 0.25));
  }, []);

  const zoomOut = useCallback(() => {
    setScale((prev) => Math.max(0.5, prev - 0.25));
  }, []);

  const fitToWidth = useCallback(() => {
    setScale(1.0);
  }, []);

  const handleClose = useCallback(() => {
    setPageNumber(1);
    setScale(1.0);
    setLoading(true);
    setError(null);
    onClose();
  }, [onClose]);

  // Memoize file object to prevent unnecessary reloads
  const fileObject = useMemo(() => {
    if (!file || !(file instanceof Uint8Array)) return undefined;
    return { data: file };
  }, [file]);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="lg"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            height: '90vh',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
      aria-labelledby="pdf-viewer-dialog-title"
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          p: 2,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Typography variant="h6" component="div" id="pdf-viewer-dialog-title" sx={{ flexGrow: 1 }}>
          {title || 'PDF Viewer'}
        </Typography>
        <IconButton onClick={handleClose} size="small" aria-label="Close PDF viewer">
          <CloseIcon />
        </IconButton>
      </Box>

      <DialogContent
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          overflow: 'auto',
          flexGrow: 1,
          p: 2,
          bgcolor: '#f5f5f5',
        }}
      >
        {loading && (
          <Box
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}
          >
            <CircularProgress />
          </Box>
        )}

        {error && (
          <Box
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}
          >
            <Typography color="error">{error}</Typography>
          </Box>
        )}

        {fileObject && !error && (
          <Document
            file={fileObject}
            onLoadSuccess={onDocumentLoadSuccess}
            onLoadError={onDocumentLoadError}
            loading={
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 4 }}>
                <CircularProgress />
              </Box>
            }
          >
            <Page
              pageNumber={pageNumber}
              scale={scale}
              renderTextLayer={true}
              renderAnnotationLayer={true}
              loading={
                <Box
                  sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 4 }}
                >
                  <CircularProgress />
                </Box>
              }
            />
          </Document>
        )}
      </DialogContent>

      <DialogActions
        sx={{
          justifyContent: 'space-between',
          px: 2,
          py: 1.5,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          {/* Page navigation */}
          <ButtonGroup size="small" variant="outlined">
            <Button onClick={goToPrevPage} disabled={pageNumber <= 1}>
              <PrevIcon />
            </Button>
            <Button onClick={goToNextPage} disabled={pageNumber >= numPages}>
              <NextIcon />
            </Button>
          </ButtonGroup>
          <Typography variant="body2" sx={{ mx: 1 }}>
            Page {pageNumber} of {numPages}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 1 }}>
          {/* Zoom controls */}
          <ButtonGroup size="small" variant="outlined">
            <Button onClick={zoomOut} disabled={scale <= 0.5}>
              <ZoomOutIcon />
            </Button>
            <Button onClick={fitToWidth}>
              <FitScreenIcon />
            </Button>
            <Button onClick={zoomIn} disabled={scale >= 3.0}>
              <ZoomInIcon />
            </Button>
          </ButtonGroup>
          <Typography variant="body2" sx={{ mx: 1, alignSelf: 'center' }}>
            {Math.round(scale * 100)}%
          </Typography>
        </Box>

        <Button onClick={handleClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
