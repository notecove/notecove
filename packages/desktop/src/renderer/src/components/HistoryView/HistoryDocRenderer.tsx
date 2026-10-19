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
import ArticleIcon from '@mui/icons-material/Article';
import {
  TASK_LINK_PATTERN,
  LINK_WITH_HEADING_PATTERN,
  mergeSplitTaskLinkNodes,
  splitInlineCode,
} from '@notecove/shared';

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

export interface TaskLinkData {
  title: string;
  stateColor: string;
  stateName: string;
  /** Short slug, e.g. "NOTE-abc" */
  slug: string;
}

interface DocRendererProps {
  doc: JSONContent;
  noteId: string;
  /** Live task data keyed by taskId (title + stateColor). Falls back to embedded title. */
  taskData?: Map<string, TaskLinkData>;
  /** Live note titles keyed by noteId. Falls back to embedded title. */
  noteTitles?: Map<string, string>;
}

// ---------------------------------------------------------------------------
// Link tokenizer (matches SlideContentRenderer pattern)
// ---------------------------------------------------------------------------

type TextToken =
  | { type: 'text'; text: string }
  | { type: 'taskLink'; id: string; title: string }
  | { type: 'noteLink'; id: string; title: string };

function tokenizeLinks(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let pos = 0;

  const taskRe = new RegExp(TASK_LINK_PATTERN.source, 'gi');
  const noteRe = new RegExp(LINK_WITH_HEADING_PATTERN.source, 'gi');

  while (pos < text.length) {
    taskRe.lastIndex = pos;
    noteRe.lastIndex = pos;
    const tm = taskRe.exec(text);
    const nm = noteRe.exec(text);

    const taskStart = tm !== null ? tm.index : text.length;
    const noteStart = nm !== null ? nm.index : text.length;

    if (taskStart === text.length && noteStart === text.length) {
      tokens.push({ type: 'text', text: text.slice(pos) });
      break;
    }

    if (taskStart <= noteStart && tm) {
      if (tm.index > pos) tokens.push({ type: 'text', text: text.slice(pos, tm.index) });
      tokens.push({ type: 'taskLink', id: tm[1] ?? '', title: tm[2] ?? '' });
      pos = tm.index + tm[0].length;
    } else if (nm) {
      if (nm.index > pos) tokens.push({ type: 'text', text: text.slice(pos, nm.index) });
      // LINK_WITH_HEADING_PATTERN groups: (1) noteId, (2) headingId, (3) title
      tokens.push({ type: 'noteLink', id: nm[1] ?? '', title: nm[3] ?? '' });
      pos = nm.index + nm[0].length;
    } else {
      break;
    }
  }

  return tokens;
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
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            mt: 0.5,
          }}
        >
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
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {filename || 'Video'}
          {durationLabel}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ my: 1 }}>
      {/* Video element — captions not applicable for user-uploaded videos */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- user-attached video has no caption track */}
      <video
        src={`nc-video://${videoPath}`}
        controls
        style={{ maxWidth: '100%', borderRadius: 4 }}
      />
      {filename && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            mt: 0.5,
          }}
        >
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
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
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
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {providerName}
              </Typography>
            )}
          </Box>
        )}
        {title && (
          <Typography
            variant="body2"
            noWrap
            sx={{
              fontWeight: 600,
            }}
          >
            {title}
          </Typography>
        )}
        {description && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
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
          noWrap
          sx={{
            color: 'text.secondary',
            display: 'block',
            mt: 0.25,
          }}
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

function applyMarks(
  content: React.ReactNode,
  marks: { type: string; attrs?: Record<string, unknown> }[],
  key: number
): React.ReactNode {
  let result = content;
  for (const mark of marks) {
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

function renderText(
  node: JSONContent,
  key: number,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>
): React.ReactNode {
  const rawText = node.text ?? '';
  const marks = node.marks ?? [];

  const tokens = tokenizeLinks(rawText);
  const hasLinks = tokens.some((t) => t.type === 'taskLink' || t.type === 'noteLink');

  if (!hasLinks) {
    return applyMarks(rawText, marks, key);
  }

  return (
    <React.Fragment key={key}>
      {tokens.map((token, i) => {
        const segKey = key * 1000 + i;
        if (token.type === 'text') {
          if (!token.text) return null;
          return applyMarks(token.text, marks, segKey);
        }
        if (token.type === 'taskLink') {
          const live = taskData.get(token.id);
          const title = live?.title ?? token.title;
          const stateColor = live?.stateColor ?? 'divider';
          const stateName = live?.stateName;
          const slug = live?.slug;
          const label = slug && stateName ? `${slug} | ${stateName} | ${title}` : title;
          return (
            <Box
              key={segKey}
              component="span"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '2px 8px',
                borderRadius: '4px',
                border: '1px solid',
                borderColor: stateColor,
                bgcolor: (theme) =>
                  theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
                fontSize: '0.9em',
                verticalAlign: 'middle',
                whiteSpace: 'nowrap',
                maxWidth: '400px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: 'text.primary',
              }}
            >
              {renderWithInlineCode(label)}
            </Box>
          );
        }
        if (token.type === 'noteLink') {
          const title = noteTitles.get(token.id) ?? token.title;
          return (
            <Box
              key={segKey}
              component="span"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.5,
                bgcolor: 'action.hover',
                borderRadius: 1,
                px: 0.75,
                py: 0.125,
                fontSize: '0.9em',
                verticalAlign: 'middle',
              }}
            >
              <ArticleIcon sx={{ fontSize: '0.9em' }} />
              {title}
            </Box>
          );
        }
        return null;
      })}
    </React.Fragment>
  );
}

// ---------------------------------------------------------------------------
// Node rendering
// ---------------------------------------------------------------------------

/** Render text, showing `backticked` spans as code */
function renderWithInlineCode(text: string): React.ReactNode {
  return splitInlineCode(text).map((part, i) =>
    part.code ? (
      <code key={i}>{part.text}</code>
    ) : (
      <React.Fragment key={i}>{part.text}</React.Fragment>
    )
  );
}

function renderNode(
  node: JSONContent,
  noteId: string,
  key: number,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>
): React.ReactNode {
  // Task links whose titles contain inline code arrive split across text nodes; rejoin them
  const merged = node.content ? { ...node, content: mergeSplitTaskLinkNodes(node.content) } : node;
  return renderNodeInner(merged, noteId, key, taskData, noteTitles);
}

function renderNodeInner(
  node: JSONContent,
  noteId: string,
  key: number,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>
): React.ReactNode {
  switch (node.type) {
    case 'doc':
      return (
        <Box key={key} sx={markdownSx}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
        </Box>
      );

    case 'paragraph':
      return (
        <Box key={key} component="p" sx={{ mb: 1, mt: 0, lineHeight: 1.6 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles)) ?? (
            <br />
          )}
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
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
        </Box>
      );
    }

    case 'bulletList':
      return (
        <Box key={key} component="ul" sx={{ pl: 2.5, mb: 1 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
        </Box>
      );

    case 'orderedList':
      return (
        <Box key={key} component="ol" sx={{ pl: 2.5, mb: 1 }}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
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
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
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
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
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
      return (
        <React.Fragment key={key}>{renderText(node, key, taskData, noteTitles)}</React.Fragment>
      );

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
          <tbody>
            {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
          </tbody>
        </Box>
      );
    }

    case 'tableRow':
      return (
        <tr key={key}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
        </tr>
      );

    case 'tableCell':
    case 'tableHeader': {
      const Tag = node.type === 'tableHeader' ? 'th' : 'td';
      return (
        <Tag key={key}>
          {node.content?.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
        </Tag>
      );
    }

    default:
      // Fallback: try to render children (for unknown wrapper nodes)
      if (node.content && node.content.length > 0) {
        return (
          <React.Fragment key={key}>
            {node.content.map((child, i) => renderNode(child, noteId, i, taskData, noteTitles))}
          </React.Fragment>
        );
      }
      return null;
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export const HistoryDocRenderer: React.FC<DocRendererProps> = ({
  doc,
  noteId,
  taskData = new Map(),
  noteTitles = new Map(),
}) => {
  if (!doc.content || doc.content.length === 0) {
    return null;
  }

  return (
    <Box sx={markdownSx}>
      {doc.content.map((node, i) => (
        <div key={i} data-paragraph-index={i}>
          {renderNode(node, noteId, i, taskData, noteTitles)}
        </div>
      ))}
    </Box>
  );
};
