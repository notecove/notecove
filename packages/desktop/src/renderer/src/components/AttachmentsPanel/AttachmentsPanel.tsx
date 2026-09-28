/**
 * Attachments Panel Component
 *
 * Displays all non-deleted attachments for the current note in a right sidebar,
 * regardless of whether they are embedded in the editor body.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Box, Typography, IconButton, CircularProgress, Tooltip } from '@mui/material';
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
  noteId: string | null;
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

export const AttachmentsPanel: React.FC<AttachmentsPanelProps> = ({ noteId, sdId, onClose }) => {
  const [attachments, setAttachments] = useState<AttachmentEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!noteId || !sdId) {
      setAttachments([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const items = await window.electronAPI.attachment.listNoteAttachments('note', noteId, sdId);
      setAttachments(items);
    } catch (err) {
      console.error('[AttachmentsPanel] Failed to load attachments:', err);
      setAttachments([]);
    } finally {
      setLoading(false);
    }
  }, [noteId, sdId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenFile = async (attachment: AttachmentEntry) => {
    if (!noteId || !sdId) return;
    try {
      switch (attachment.type) {
        case 'pdf':
          await window.electronAPI.attachment.getPdfPath('note', noteId, sdId, attachment.id);
          break;
        case 'video':
          await window.electronAPI.attachment.getVideoPath('note', noteId, sdId, attachment.id);
          break;
        default:
          await window.electronAPI.attachment.getFilePath('note', noteId, sdId, attachment.id);
      }
    } catch (err) {
      console.error('[AttachmentsPanel] Failed to open attachment:', err);
    }
  };

  const handleExportFile = async (attachment: AttachmentEntry) => {
    if (!noteId || !sdId) return;
    try {
      switch (attachment.type) {
        case 'pdf':
          await window.electronAPI.attachment.exportPdf('note', noteId, sdId, attachment.id);
          break;
        case 'video':
          await window.electronAPI.attachment.exportVideo('note', noteId, sdId, attachment.id);
          break;
        default:
          await window.electronAPI.attachment.exportFile('note', noteId, sdId, attachment.id);
      }
    } catch (err) {
      console.error('[AttachmentsPanel] Failed to export attachment:', err);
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
              No attachments for this note.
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
