/**
 * HistoryDocRenderer
 *
 * Renders a ProseMirror JSON document for the history preview pane.
 * Unlike the markdown pipeline, this renderer handles all Notecove node types:
 * text, headings, lists, images (loaded via IPC), oEmbed unfurls, PDFs, and videos.
 */

import React, { useState, useEffect } from 'react';
import { Box, Typography } from '@mui/material';
import ImageIcon from '@mui/icons-material/Image';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import VideocamIcon from '@mui/icons-material/Videocam';
import LinkIcon from '@mui/icons-material/Link';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface JSONContent {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

interface DocRendererProps {
  doc: JSONContent;
  noteId: string;
}

// ---------------------------------------------------------------------------
// Shared styles
// ---------------------------------------------------------------------------

const markdownSx = {
  '& h1': { fontSize: '1.5rem', fontWeight: 700, mb: 1, mt: 0 },
  '& h2': { fontSize: '1.25rem', fontWeight: 700, mb: 0.75, mt: 1.5 },
  '& h3': { fontSize: '1.1rem', fontWeight: 600, mb: 0.5, mt: 1 },
  '& h4,& h5,& h6': { fontWeight: 600, mb: 0.5, mt: 1 },
  '& p': { mb: 1, mt: 0, lineHeight: 1.6 },
  '& ul,& ol': { pl: 2.5, mb: 1 },
  '& li': { mb: 0.25 },
  '& strong': { fontWeight: 700 },
  '& em': { fontStyle: 'italic' },
  '& u': { textDecoration: 'underline' },
  '& s': { textDecoration: 'line-through' },
  '& code': {
    fontFamily: 'monospace',
    bgcolor: 'action.hover',
    px: 0.5,
    borderRadius: 0.5,
    fontSize: '0.85em',
  },
  '& pre': { bgcolor: 'action.hover', p: 1.5, borderRadius: 1, overflow: 'auto', mb: 1 },
  '& blockquote': {
    borderLeft: '3px solid',
    borderColor: 'divider',
    pl: 1.5,
    ml: 0,
    color: 'text.secondary',
  },
} as const;

// ---------------------------------------------------------------------------
// Leaf media components (async IPC loads)
// ---------------------------------------------------------------------------

interface HistoryImageProps {
  sdId: string;
  imageId: string;
  alt: string;
  caption?: string;
  width?: string;
}

const HistoryImage: React.FC<HistoryImageProps> = ({ sdId, imageId, alt, caption, width }) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!sdId || !imageId) return;
    window.electronAPI.image
      .getDataUrl(sdId, imageId)
      .then(setDataUrl)
      .catch(() => setDataUrl(null));
  }, [sdId, imageId]);

  if (!dataUrl) {
    return (
      <Box
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          color: 'text.secondary',
          my: 1,
        }}
      >
        <ImageIcon fontSize="small" />
        <Typography variant="caption">{alt || 'Image'}</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ my: 1 }}>
      <img
        src={dataUrl}
        alt={alt}
        style={{ maxWidth: width ?? '100%', height: 'auto', display: 'block', borderRadius: 4 }}
      />
      {caption && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
          {caption}
        </Typography>
      )}
    </Box>
  );
};

interface HistoryVideoProps {
  sdId: string;
  noteId: string;
  attachmentId: string;
  filename: string;
  duration?: number;
}

const HistoryVideo: React.FC<HistoryVideoProps> = ({
  sdId,
  noteId,
  attachmentId,
  filename,
  duration,
}) => {
  const [videoPath, setVideoPath] = useState<string | null>(null);

  useEffect(() => {
    if (!sdId || !noteId || !attachmentId) return;
    window.electronAPI.attachment
      .getVideoPath('note', noteId, sdId, attachmentId)
      .then(setVideoPath)
      .catch(() => setVideoPath(null));
  }, [sdId, noteId, attachmentId]);

  const durationLabel =
    duration != null
      ? ` · ${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`
      : '';

  if (!videoPath) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          p: 1,
          my: 1,
          borderRadius: 1,
          bgcolor: 'action.hover',
        }}
      >
        <VideocamIcon fontSize="small" color="action" />
        <Typography variant="body2" color="text.secondary">
          {filename || 'Video'}
          {durationLabel}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ my: 1 }}>
      {/* Video element — captions not applicable for user-uploaded videos */}
      <video src={`file://${videoPath}`} controls style={{ maxWidth: '100%', borderRadius: 4 }} />
      {filename && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
          {filename}
          {durationLabel}
        </Typography>
      )}
    </Box>
  );
};

interface HistoryPdfProps {
  sdId: string;
  noteId: string;
  attachmentId: string;
  filename: string;
  pageCount?: number;
}

const HistoryPdf: React.FC<HistoryPdfProps> = ({ filename, pageCount }) => {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        p: 1.5,
        my: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <PictureAsPdfIcon color="error" fontSize="small" />
      <Box>
        <Typography variant="body2">{filename || 'PDF'}</Typography>
        {pageCount != null && (
          <Typography variant="caption" color="text.secondary">
            {pageCount} {pageCount === 1 ? 'page' : 'pages'}
          </Typography>
        )}
      </Box>
    </Box>
  );
};

interface HistoryUnfurlProps {
  url: string;
  title: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  providerName: string | null;
}

const HistoryUnfurl: React.FC<HistoryUnfurlProps> = ({
  url,
  title,
  description,
  thumbnailUrl,
  providerName,
}) => {
  return (
    <Box
      sx={{
        display: 'flex',
        gap: 1.5,
        p: 1.5,
        my: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        overflow: 'hidden',
      }}
    >
      {thumbnailUrl && (
        <Box
          component="img"
          src={thumbnailUrl}
          alt=""
          sx={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 0.5, flexShrink: 0 }}
        />
      )}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        {(providerName || title) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.25 }}>
            <LinkIcon sx={{ fontSize: 12, color: 'text.secondary' }} />
            {providerName && (
              <Typography variant="caption" color="text.secondary">
                {providerName}
              </Typography>
            )}
          </Box>
        )}
        {title && (
          <Typography variant="body2" fontWeight={600} noWrap>
            {title}
          </Typography>
        )}
        {description && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {description}
          </Typography>
        )}
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          display="block"
          sx={{ mt: 0.25 }}
        >
          {url}
        </Typography>
      </Box>
    </Box>
  );
};

// ---------------------------------------------------------------------------
// Text rendering with marks
// ---------------------------------------------------------------------------

function renderText(node: JSONContent, key: number): React.ReactNode {
  const text = node.text ?? '';
  if (!node.marks || node.marks.length === 0) {
    return text;
  }

  let result: React.ReactNode = text;
  for (const mark of node.marks) {
    switch (mark.type) {
      case 'bold':
        result = <strong key={key}>{result}</strong>;
        break;
      case 'italic':
        result = <em key={key}>{result}</em>;
        break;
      case 'underline':
        result = <u key={key}>{result}</u>;
        break;
      case 'strike':
        result = <s key={key}>{result}</s>;
        break;
      case 'code':
        result = (
          <Box
            key={key}
            component="code"
            sx={{
              fontFamily: 'monospace',
              bgcolor: 'action.hover',
              px: 0.5,
              borderRadius: 0.5,
              fontSize: '0.85em',
            }}
          >
            {result}
          </Box>
        );
        break;
      case 'link': {
        const href = mark.attrs?.['href'] as string | undefined;
        result = (
          <Box
            key={key}
            component="a"
            href={href}
            target="_blank"
            rel="noreferrer"
            sx={{ color: 'primary.main' }}
          >
            {result}
          </Box>
        );
        break;
      }
      default:
        break;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Node rendering
// ---------------------------------------------------------------------------

function renderNode(node: JSONContent, noteId: string, key: number): React.ReactNode {
  switch (node.type) {
    case 'doc':
      return (
        <Box key={key} sx={markdownSx}>
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );

    case 'paragraph':
      return (
        <Box key={key} component="p" sx={{ mb: 1, mt: 0, lineHeight: 1.6 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i)) ?? <br />}
        </Box>
      );

    case 'heading': {
      const level = (node.attrs?.['level'] as number) ?? 1;
      const variant = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[level - 1] ?? 'h6';
      const sizes: Record<string, string> = {
        h1: '1.5rem',
        h2: '1.25rem',
        h3: '1.1rem',
      };
      return (
        <Box
          key={key}
          component={variant}
          sx={{ fontSize: sizes[variant], fontWeight: 700, mb: 0.75, mt: level === 1 ? 0 : 1.5 }}
        >
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );
    }

    case 'bulletList':
      return (
        <Box key={key} component="ul" sx={{ pl: 2.5, mb: 1 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );

    case 'orderedList':
      return (
        <Box key={key} component="ol" sx={{ pl: 2.5, mb: 1 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );

    case 'listItem':
    case 'taskItem': {
      const checked = node.attrs?.['checked'] as boolean | undefined;
      return (
        <Box key={key} component="li" sx={{ mb: 0.25 }}>
          {node.type === 'taskItem' && (
            <input type="checkbox" checked={checked ?? false} readOnly style={{ marginRight: 4 }} />
          )}
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );
    }

    case 'blockquote':
      return (
        <Box
          key={key}
          component="blockquote"
          sx={{
            borderLeft: '3px solid',
            borderColor: 'divider',
            pl: 1.5,
            ml: 0,
            color: 'text.secondary',
            mb: 1,
          }}
        >
          {node.content?.map((child, i) => renderNode(child, noteId, i))}
        </Box>
      );

    case 'codeBlock': {
      const lang = node.attrs?.['language'] as string | undefined;
      return (
        <Box
          key={key}
          component="pre"
          sx={{ bgcolor: 'action.hover', p: 1.5, borderRadius: 1, overflow: 'auto', mb: 1 }}
        >
          <code data-language={lang}>
            {node.content?.map((child) => (child.type === 'text' ? child.text : '')).join('')}
          </code>
        </Box>
      );
    }

    case 'horizontalRule':
      return (
        <Box
          key={key}
          component="hr"
          sx={{ my: 2, border: 'none', borderTop: '1px solid', borderColor: 'divider' }}
        />
      );

    case 'hardBreak':
      return <br key={key} />;

    case 'text':
      return <React.Fragment key={key}>{renderText(node, key)}</React.Fragment>;

    // ---------------------------------------------------------------------------
    // Notecove custom nodes
    // ---------------------------------------------------------------------------

    case 'notecoveImage': {
      const attrs = node.attrs ?? {};
      const sdId = attrs['sdId'] as string | null;
      const imageId = attrs['imageId'] as string | null;
      if (!sdId || !imageId) {
        return (
          <Box
            key={key}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}
          >
            <ImageIcon fontSize="small" />
            <Typography variant="caption">Image</Typography>
          </Box>
        );
      }
      const alt = (attrs['alt'] as string) ?? '';
      const caption = attrs['caption'] as string | undefined;
      const width = attrs['width'] as string | undefined;
      return (
        <HistoryImage
          key={key}
          sdId={sdId}
          imageId={imageId}
          alt={alt}
          {...(caption !== undefined ? { caption } : {})}
          {...(width !== undefined ? { width } : {})}
        />
      );
    }

    case 'notecoveVideo': {
      const attrs = node.attrs ?? {};
      const sdId = attrs['sdId'] as string | null;
      const attachmentId = attrs['attachmentId'] as string | null;
      if (!sdId || !attachmentId) {
        return (
          <Box
            key={key}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary', my: 1 }}
          >
            <VideocamIcon fontSize="small" />
            <Typography variant="caption">
              {(attrs['filename'] as string | undefined) ?? 'Video'}
            </Typography>
          </Box>
        );
      }
      const filename = (attrs['filename'] as string | undefined) ?? '';
      const duration = attrs['duration'] as number | undefined;
      return (
        <HistoryVideo
          key={key}
          sdId={sdId}
          noteId={noteId}
          attachmentId={attachmentId}
          filename={filename}
          {...(duration !== undefined ? { duration } : {})}
        />
      );
    }

    case 'notecovePdf': {
      const attrs = node.attrs ?? {};
      const sdId = (attrs['sdId'] as string | undefined) ?? '';
      const attachmentId = (attrs['attachmentId'] as string | undefined) ?? '';
      const filename = (attrs['filename'] as string | undefined) ?? 'PDF';
      const pageCount = attrs['pageCount'] as number | undefined;
      return (
        <HistoryPdf
          key={key}
          sdId={sdId}
          noteId={noteId}
          attachmentId={attachmentId}
          filename={filename}
          {...(pageCount !== undefined ? { pageCount } : {})}
        />
      );
    }

    case 'oembedUnfurl': {
      const attrs = node.attrs ?? {};
      const url = attrs['url'] as string | undefined;
      if (!url) return null;
      return (
        <HistoryUnfurl
          key={key}
          url={url}
          title={(attrs['title'] as string | null) ?? null}
          description={(attrs['description'] as string | null) ?? null}
          thumbnailUrl={(attrs['thumbnailUrl'] as string | null) ?? null}
          providerName={(attrs['providerName'] as string | null) ?? null}
        />
      );
    }

    case 'table': {
      return (
        <Box
          key={key}
          component="table"
          sx={{
            borderCollapse: 'collapse',
            mb: 1,
            '& td, & th': { border: '1px solid', borderColor: 'divider', px: 1, py: 0.5 },
          }}
        >
          <tbody>{node.content?.map((child, i) => renderNode(child, noteId, i))}</tbody>
        </Box>
      );
    }

    case 'tableRow':
      return <tr key={key}>{node.content?.map((child, i) => renderNode(child, noteId, i))}</tr>;

    case 'tableCell':
    case 'tableHeader': {
      const Tag = node.type === 'tableHeader' ? 'th' : 'td';
      return <Tag key={key}>{node.content?.map((child, i) => renderNode(child, noteId, i))}</Tag>;
    }

    default:
      // Fallback: try to render children (for unknown wrapper nodes)
      if (node.content && node.content.length > 0) {
        return (
          <React.Fragment key={key}>
            {node.content.map((child, i) => renderNode(child, noteId, i))}
          </React.Fragment>
        );
      }
      return null;
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export const HistoryDocRenderer: React.FC<DocRendererProps> = ({ doc, noteId }) => {
  if (!doc.content || doc.content.length === 0) {
    return null;
  }

  return <Box sx={markdownSx}>{doc.content.map((node, i) => renderNode(node, noteId, i))}</Box>;
};
