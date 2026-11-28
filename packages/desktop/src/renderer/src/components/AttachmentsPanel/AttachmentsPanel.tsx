/**
 * Attachments Panel Component
 *
 * Displays all non-deleted attachments for the current note in a right sidebar,
 * regardless of whether they are embedded in the editor body.
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Box, Typography, IconButton, CircularProgress, Tooltip, Alert } from '@mui/material';
import {
  Close as CloseIcon,
  Collections as CollectionsIcon,
  PictureAsPdf as PdfIcon,
  Videocam as VideoIcon,
  Image as ImageIcon,
  AttachFile as FileIcon,
  OpenInNew as OpenIcon,
  FileDownload as ExportIcon,
} from '@mui/icons-material';

type AttachmentEntry = {
  id: string;
  sdId: string;
  itemId: string | null;
  filename: string;
  mimeType: string;
  type: string;
  size: number;
  created: number;
  deletedAt: number | null;
  width: number | null;
  height: number | null;
  pageCount: number | null;
  pdfTitle: string | null;
  pdfAuthor: string | null;
  duration: number | null;
  codec: string | null;
};

interface AttachmentsPanelProps {
  itemType: 'note' | 'task';
  itemId: string | null;
  sdId: string | null;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentTypeIcon({ type }: { type: string }) {
  switch (type) {
    case 'image':
      return <ImageIcon sx={{ fontSize: 18, color: 'text.secondary' }} />;
    case 'pdf':
      return <PdfIcon sx={{ fontSize: 18, color: 'error.main' }} />;
    case 'video':
      return <VideoIcon sx={{ fontSize: 18, color: 'primary.main' }} />;
    default:
      return <FileIcon sx={{ fontSize: 18, color: 'text.secondary' }} />;
  }
}

export const AttachmentsPanel: React.FC<AttachmentsPanelProps> = ({
  itemType,
  itemId,
  sdId,
  onClose,
}) => {
  const [attachments, setAttachments] = useState<AttachmentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const loadRequestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadRequestIdRef.current;
    if (!itemId || !sdId) {
      setAttachments([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const items = await window.electronAPI.attachment.listAttachments(itemType, itemId, sdId);
      if (loadRequestIdRef.current !== requestId) return;
      setAttachments(items);
      setErrorMessage(null);
    } catch (err) {
      if (loadRequestIdRef.current !== requestId) return;
      console.error('[AttachmentsPanel] Failed to load attachments:', err);
      setAttachments([]);
      setErrorMessage("Couldn't load attachments. Please try again.");
    } finally {
      if (loadRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [itemType, itemId, sdId]);

  useEffect(() => {
    void load();
  }, [load]);

  // One switch keyed by attachment.type instead of two, so a new type (or a
  // change to the pdf/video/default grouping) only needs to be taught here once.
  const getAttachmentActions = (
    type: string
  ): {
    open: (
      itemType: 'note' | 'task',
      itemId: string,
      sdId: string,
      attachmentId: string
    ) => Promise<unknown>;
    export: (
      itemType: 'note' | 'task',
      itemId: string,
      sdId: string,
      attachmentId: string
    ) => Promise<unknown>;
  } => {
    switch (type) {
      case 'pdf':
        return {
          open: window.electronAPI.attachment.getPdfPath,
          export: window.electronAPI.attachment.exportPdf,
        };
      case 'video':
        return {
          open: window.electronAPI.attachment.getVideoPath,
          export: window.electronAPI.attachment.exportVideo,
        };
      default:
        return {
          open: window.electronAPI.attachment.getFilePath,
          export: window.electronAPI.attachment.exportFile,
        };
    }
  };

  const handleOpenFile = async (attachment: AttachmentEntry) => {
    if (!itemId || !sdId) return;
    try {
      await getAttachmentActions(attachment.type).open(itemType, itemId, sdId, attachment.id);
      setErrorMessage(null);
    } catch (err) {
      console.error('[AttachmentsPanel] Failed to open attachment:', err);
      setErrorMessage(`Couldn't open "${attachment.filename}".`);
    }
  };

  const handleExportFile = async (attachment: AttachmentEntry) => {
    if (!itemId || !sdId) return;
    try {
      await getAttachmentActions(attachment.type).export(itemType, itemId, sdId, attachment.id);
      setErrorMessage(null);
    } catch (err) {
      console.error('[AttachmentsPanel] Failed to export attachment:', err);
      setErrorMessage(`Couldn't export "${attachment.filename}".`);
    }
  };

  return (
    <Box
      data-testid="attachments-panel"
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          py: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
          flexShrink: 0,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CollectionsIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
          <Typography
            variant="subtitle2"
            sx={{
              fontWeight: 600,
            }}
          >
            Attachments
          </Typography>
          {!loading && attachments.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                backgroundColor: 'action.selected',
                borderRadius: 1,
                px: 0.75,
                py: 0.25,
                fontWeight: 600,
                lineHeight: 1.5,
              }}
            >
              {attachments.length}
            </Typography>
          )}
        </Box>
        <IconButton
          size="small"
          onClick={onClose}
          aria-label="Close attachments"
          data-testid="attachments-panel-close"
        >
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {errorMessage && (
        <Alert
          severity="error"
          onClose={() => {
            setErrorMessage(null);
          }}
          sx={{ flexShrink: 0, borderRadius: 0 }}
        >
          {errorMessage}
        </Alert>
      )}

      {/* Content */}
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress size={24} />
          </Box>
        ) : attachments.length === 0 ? (
          <Box sx={{ p: 3, textAlign: 'center' }}>
            <CollectionsIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              No attachments for this {itemType === 'task' ? 'task' : 'note'}.
            </Typography>
          </Box>
        ) : (
          <Box sx={{ p: 1 }}>
            {attachments.map((attachment) => (
              <Box
                key={attachment.id}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  p: 1,
                  mb: 0.5,
                  borderRadius: 1,
                  '&:hover': { backgroundColor: 'action.hover' },
                  '&:hover .attachment-actions': { opacity: 1 },
                }}
              >
                <AttachmentTypeIcon type={attachment.type} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    title={attachment.filename}
                    sx={{
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {attachment.filename}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {formatBytes(attachment.size)}
                  </Typography>
                </Box>
                <Box
                  className="attachment-actions"
                  sx={{ display: 'flex', gap: 0.25, opacity: 0, transition: 'opacity 0.15s' }}
                >
                  <Tooltip title="Open">
                    <IconButton
                      size="small"
                      onClick={() => void handleOpenFile(attachment)}
                      aria-label={`Open ${attachment.filename}`}
                    >
                      <OpenIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Export">
                    <IconButton
                      size="small"
                      onClick={() => void handleExportFile(attachment)}
                      aria-label={`Export ${attachment.filename}`}
                    >
                      <ExportIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
};
