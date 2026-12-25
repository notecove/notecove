/**
 * RichCommentContent component
 *
 * Read-only renderer for a comment's ProseMirror JSON (`contentJson`). Every node
 * becomes a React element (no innerHTML), so unknown nodes and marks can only
 * degrade to their text. Legacy comments (no valid `contentJson`) render through
 * CommentContent, and text nodes reuse its tokenizer so @mentions, :emoji:, URLs
 * and note/task link chips keep working inside rich text.
 */

import React, { useEffect, useState } from 'react';
import { Typography, Box } from '@mui/material';
import { getFileIconCategory, type FileIconCategory } from '@notecove/shared';
import { useLinkOpenMenu } from '../LinkContextMenu';
import { CommentContent, parseCommentContent, type ChipMenuHandlers } from './CommentContent';

interface PMMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface PMNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: PMMark[];
  content?: PMNode[];
}

interface RichCommentContentProps {
  /** Legacy plain-text content, used when contentJson is absent or invalid */
  content: string;
  /** Serialized ProseMirror doc; null/undefined for legacy comments */
  contentJson?: string | null | undefined;
  onOpenNote?: (noteId: string, headingId?: string) => void;
  onOpenTask?: (taskId: string) => void;
  variant?: 'body1' | 'body2' | 'caption';
  /** Parent item, needed to resolve file attachments (notecoveFile nodes) for click-to-open */
  itemId?: string | null | undefined;
  itemType?: 'note' | 'task' | 'channel';
}

/** Context needed to resolve/open notecoveFile attachments; itemType defaults to 'note' (see RichCommentContentProps). */
interface FileRenderContext {
  itemId: string | null;
  itemType: 'note' | 'task' | 'channel';
}

const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'notecove:'];

function isSafeUrl(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  try {
    return SAFE_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

function parseDoc(contentJson: string | null | undefined): PMNode | null {
  if (!contentJson) return null;
  try {
    const parsed: unknown = JSON.parse(contentJson);
    if (parsed && typeof parsed === 'object' && (parsed as PMNode).type === 'doc') {
      return parsed as PMNode;
    }
  } catch {
    // Malformed: caller falls back to legacy content
  }
  return null;
}

/**
 * Comment image. Images are ordinary attachments of the parent note/task, referenced
 * by id; the bytes come from the main process as a data URL (same path the editor uses).
 */
const CommentImage: React.FC<{ imageId: string; sdId: string | null; alt: string }> = ({
  imageId,
  sdId,
  alt,
}) => {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; src?: string }>({
    status: 'loading',
  });

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const resolvedSdId = sdId ?? (await window.electronAPI.sd.getActive());
        if (!resolvedSdId) throw new Error('No storage directory');
        const media = await window.electronAPI.media.getByRef(resolvedSdId, imageId);
        const src = media
          ? media.dataUrl
          : await window.electronAPI.image.getDataUrl(resolvedSdId, imageId);
        if (!src) throw new Error('Image not found');
        if (!cancelled) setState({ status: 'ready', src });
      } catch {
        if (!cancelled) setState({ status: 'error' });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [imageId, sdId]);

  if (state.status === 'error') {
    return (
      <Typography variant="caption" color="text.secondary">
        {`Image unavailable: ${alt}`}
      </Typography>
    );
  }
  if (state.status === 'loading' || !state.src) {
    return (
      <Typography variant="caption" color="text.secondary" aria-busy="true">
        Loading image…
      </Typography>
    );
  }
  return (
    <Box
      component="img"
      src={state.src}
      alt={alt}
      sx={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', alignSelf: 'flex-start' }}
    />
  );
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function iconForFileCategory(category: FileIconCategory): string {
  switch (category) {
    case 'document':
      return '📄';
    case 'spreadsheet':
      return '📊';
    case 'presentation':
      return '📽';
    case 'archive':
      return '🗜';
    case 'audio':
      return '🎵';
    case 'text':
      return '📝';
    case 'code':
      return '💻';
    default:
      return '📎';
  }
}

/**
 * Read-only file-attachment chip. Clicking resolves a local path for the attachment
 * (scoped to the parent item) and opens it via the OS, mirroring NotecoveFile's live
 * editable node view.
 */
const CommentFile: React.FC<{
  attachmentId: string;
  sdId: string | null;
  filename: string;
  mimeType: string | null;
  size: number | null;
  itemId: string | null;
  itemType: 'note' | 'task' | 'channel';
}> = ({ attachmentId, sdId, filename, mimeType, size, itemId, itemType }) => {
  const [opening, setOpening] = useState(false);
  const category = mimeType ? getFileIconCategory(mimeType) : 'generic';

  const handleClick = (): void => {
    if (!itemId || !sdId || opening) return;
    setOpening(true);
    void (async () => {
      try {
        const filePath = await window.electronAPI.attachment.getFilePath(
          itemType,
          itemId,
          sdId,
          attachmentId
        );
        if (filePath) await window.electronAPI.shell.openPath(filePath);
      } finally {
        setOpening(false);
      }
    })();
  };

  return (
    <Box
      component="span"
      onClick={handleClick}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.5,
        borderRadius: 1,
        bgcolor: 'action.hover',
        cursor: itemId && sdId ? 'pointer' : 'default',
        alignSelf: 'flex-start',
        '&:hover': itemId && sdId ? { bgcolor: 'action.selected' } : undefined,
      }}
    >
      <span aria-hidden="true">{iconForFileCategory(category)}</span>
      <Typography variant="body2" component="span">
        {filename}
      </Typography>
      {typeof size === 'number' && (
        <Typography variant="caption" color="text.secondary" component="span">
          {formatFileSize(size)}
        </Typography>
      )}
    </Box>
  );
};

/** Wrap already-rendered inline content in the node's marks (outermost mark last). */
function applyMarks(node: PMNode, inner: React.ReactNode, key: string): React.ReactNode {
  let out = inner;
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'bold':
        out = <strong key={key}>{out}</strong>;
        break;
      case 'italic':
        out = <em key={key}>{out}</em>;
        break;
      case 'strike':
        out = <s key={key}>{out}</s>;
        break;
      case 'underline':
        out = <u key={key}>{out}</u>;
        break;
      case 'code':
        out = (
          <Box
            key={key}
            component="code"
            sx={{ fontFamily: 'monospace', bgcolor: 'action.hover', px: 0.5, borderRadius: 0.5 }}
          >
            {out}
          </Box>
        );
        break;
      case 'link': {
        const href = mark.attrs?.['href'];
        if (isSafeUrl(href)) {
          out = (
            <a
              key={key}
              href={href}
              onClick={(e) => {
                e.preventDefault();
                void window.electronAPI.shell.openExternal(href);
              }}
              style={{ color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
            >
              {out}
            </a>
          );
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}

function renderChildren(
  node: PMNode,
  menu: ChipMenuHandlers,
  prefix: string,
  fileCtx: FileRenderContext
): React.ReactNode[] {
  return (node.content ?? []).map((child, i) => renderNode(child, menu, `${prefix}.${i}`, fileCtx));
}

function renderNode(
  node: PMNode,
  menu: ChipMenuHandlers,
  key: string,
  fileCtx: FileRenderContext
): React.ReactNode {
  switch (node.type) {
    case 'text': {
      const text = node.text ?? '';
      const hasLink = node.marks?.some((m) => m.type === 'link' && isSafeUrl(m.attrs?.['href']));
      // Link text stays literal so we never nest anchors inside the link mark
      const inner = hasLink ? text : parseCommentContent(text, menu);
      return (
        <React.Fragment key={key}>
          {applyMarks(node, Array.isArray(inner) ? <>{inner}</> : inner, key)}
        </React.Fragment>
      );
    }
    case 'hardBreak':
      return <br key={key} />;
    case 'paragraph':
      return (
        <Box key={key} component="p" sx={{ m: 0, whiteSpace: 'pre-wrap' }}>
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    case 'heading': {
      const raw = node.attrs?.['level'];
      const level = typeof raw === 'number' ? Math.min(Math.max(raw, 1), 6) : 1;
      return (
        <Box
          key={key}
          component={`h${level}` as 'h1'}
          sx={{ m: 0, fontSize: `${Math.max(1.3 - (level - 1) * 0.1, 1)}em`, fontWeight: 600 }}
        >
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    }
    case 'bulletList':
      return (
        <Box key={key} component="ul" sx={{ m: 0, pl: 2.5 }}>
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    case 'orderedList':
      return (
        <Box key={key} component="ol" sx={{ m: 0, pl: 2.5 }}>
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    case 'taskList':
      return (
        <Box key={key} component="ul" sx={{ m: 0, pl: 0, listStyle: 'none' }}>
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    case 'listItem':
      return <li key={key}>{renderChildren(node, menu, key, fileCtx)}</li>;
    case 'taskItem': {
      const checked = node.attrs?.['checked'] === true;
      return (
        <Box key={key} component="li" sx={{ display: 'flex', gap: 0.75, alignItems: 'baseline' }}>
          <input type="checkbox" checked={checked} disabled readOnly />
          <div>{renderChildren(node, menu, key, fileCtx)}</div>
        </Box>
      );
    }
    case 'blockquote':
      return (
        <Box
          key={key}
          component="blockquote"
          sx={{ m: 0, pl: 1.5, borderLeft: 3, borderColor: 'divider', color: 'text.secondary' }}
        >
          {renderChildren(node, menu, key, fileCtx)}
        </Box>
      );
    case 'codeBlock':
      return (
        <Box
          key={key}
          component="pre"
          sx={{
            m: 0,
            p: 1,
            overflowX: 'auto',
            fontFamily: 'monospace',
            bgcolor: 'action.hover',
            borderRadius: 0.5,
          }}
        >
          <code>{(node.content ?? []).map((c) => c.text ?? '').join('')}</code>
        </Box>
      );
    case 'horizontalRule':
      return <hr key={key} />;
    case 'table':
      return (
        <Box key={key} sx={{ overflowX: 'auto' }}>
          <Box
            component="table"
            sx={{
              borderCollapse: 'collapse',
              '& td, & th': { border: 1, borderColor: 'divider', px: 1, py: 0.25 },
            }}
          >
            <tbody>{renderChildren(node, menu, key, fileCtx)}</tbody>
          </Box>
        </Box>
      );
    case 'tableRow':
      return <tr key={key}>{renderChildren(node, menu, key, fileCtx)}</tr>;
    case 'tableHeader':
      return <th key={key}>{renderChildren(node, menu, key, fileCtx)}</th>;
    case 'tableCell':
      return <td key={key}>{renderChildren(node, menu, key, fileCtx)}</td>;
    case 'notecoveImage': {
      const imageId = node.attrs?.['imageId'];
      if (typeof imageId !== 'string' || !imageId) return null;
      const sdId = node.attrs?.['sdId'];
      const alt = node.attrs?.['alt'];
      return (
        <CommentImage
          key={key}
          imageId={imageId}
          sdId={typeof sdId === 'string' && sdId ? sdId : null}
          alt={typeof alt === 'string' ? alt : ''}
        />
      );
    }
    case 'notecoveFile': {
      const attachmentId = node.attrs?.['attachmentId'];
      if (typeof attachmentId !== 'string' || !attachmentId) return null;
      const sdId = node.attrs?.['sdId'];
      const filename = node.attrs?.['filename'];
      const mimeType = node.attrs?.['mimeType'];
      const size = node.attrs?.['size'];
      return (
        <CommentFile
          key={key}
          attachmentId={attachmentId}
          sdId={typeof sdId === 'string' && sdId ? sdId : null}
          filename={typeof filename === 'string' && filename ? filename : 'Attachment'}
          mimeType={typeof mimeType === 'string' ? mimeType : null}
          size={typeof size === 'number' ? size : null}
          itemId={fileCtx.itemId}
          itemType={fileCtx.itemType}
        />
      );
    }
    case 'inlineMath':
    case 'blockMath': {
      const latex = node.attrs?.['latex'];
      return (
        <Box key={key} component="code" sx={{ fontFamily: 'monospace' }}>
          {typeof latex === 'string' ? latex : ''}
        </Box>
      );
    }
    default:
      // Unknown node: keep whatever text it contains
      return <React.Fragment key={key}>{renderChildren(node, menu, key, fileCtx)}</React.Fragment>;
  }
}

export const RichCommentContent: React.FC<RichCommentContentProps> = ({
  content,
  contentJson,
  onOpenNote,
  onOpenTask,
  variant = 'body2',
  itemId = null,
  itemType = 'note',
}) => {
  const fileCtx: FileRenderContext = { itemId, itemType };
  const { onContextMenu, onKeyDown, onClick, menu } = useLinkOpenMenu({
    openOnActivate: true,
    canOpen: (target) => (target.kind === 'task' ? !!onOpenTask : !!onOpenNote),
    onOpen: (target) => {
      if (target.kind === 'task') onOpenTask?.(target.id);
      else onOpenNote?.(target.id, target.headingId);
    },
  });

  const doc = parseDoc(contentJson);
  if (!doc) {
    return (
      <CommentContent
        content={content}
        {...(onOpenNote ? { onOpenNote } : {})}
        {...(onOpenTask ? { onOpenTask } : {})}
        variant={variant}
      />
    );
  }

  return (
    <Typography
      variant={variant}
      component="div"
      sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, overflowWrap: 'anywhere' }}
    >
      {renderChildren(doc, { onContextMenu, onKeyDown, onClick }, 'n', fileCtx)}
      {menu}
    </Typography>
  );
};
