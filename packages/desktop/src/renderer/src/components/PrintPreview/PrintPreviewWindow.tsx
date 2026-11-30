/**
 * PrintPreviewWindow Component
 *
 * A dedicated window for displaying print preview of a note.
 * Shows the note content formatted for printing with comments as endnotes.
 */

import { commentPlainText, commentHasContent } from '@notecove/shared/comments';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  InputAdornment,
  MenuItem,
  Select,
  TextField,
  Typography,
  CircularProgress,
} from '@mui/material';
import type { TaskCache } from '../../types/electron/task-types';
import PrintIcon from '@mui/icons-material/Print';
import CloseIcon from '@mui/icons-material/Close';
import type { JSONContent } from '@tiptap/core';
import {
  generatePrintHtml,
  getPageCss,
  getDefaultPaperSize,
  getDefaultMargin,
  type TaskDataForPrint,
  type CommentThreadForPrint,
  type PaperSize,
  type PrintPageOptions,
} from '../../services/print';
import { PRIORITY_LABELS } from '../TaskDetailPanel/TaskDetailMetadata';

interface PrintPreviewWindowProps {
  /** Note ID to preview for printing. Mutually exclusive with taskId. */
  noteId?: string;
  /** Task ID to preview for printing. Mutually exclusive with noteId. */
  taskId?: string;
}

/** Print stylesheet for 11pt base text with light mode colors */
const printStyles = `
  /* Force light color scheme so OS dark mode doesn't invert colors when printing */
  :root {
    color-scheme: light;
  }

  .print-content {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #000;
  }
  /* Prevent the first element's margin-top from doubling the page margin.
     The container already provides the full margin via padding (preview) or
     @page margin (print); the first child's margin-top would add on top of that. */
  .print-content > :first-child {
    margin-top: 0;
  }
  .print-content h1 {
    font-size: 22pt;
    font-weight: 600;
    margin: 1em 0 0.5em;
  }
  .print-content h2 {
    font-size: 18pt;
    font-weight: 600;
    margin: 1em 0 0.5em;
  }
  .print-content h3 {
    font-size: 14pt;
    font-weight: 600;
    margin: 1em 0 0.5em;
  }
  .print-content h4, .print-content h5, .print-content h6 {
    font-size: 12pt;
    font-weight: 600;
    margin: 1em 0 0.5em;
  }
  .print-content p {
    margin: 0.5em 0;
  }

  /* Inline code */
  .print-content code {
    font-family: 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', monospace;
    background: #f5f5f5;
    padding: 0.1em 0.3em;
    border-radius: 3px;
    font-size: 10pt;
  }

  /* Code blocks */
  .print-content pre {
    background: #f5f5f5;
    padding: 1em;
    border-radius: 4px;
    overflow-x: auto;
    font-size: 10pt;
    border: 1px solid #e0e0e0;
  }
  .print-content pre code {
    background: none;
    padding: 0;
  }

  /* Syntax highlighting (highlight.js/lowlight tokens) */
  .print-content .hljs-comment,
  .print-content .hljs-quote { color: #6a737d; font-style: italic; }
  .print-content .hljs-keyword,
  .print-content .hljs-selector-tag,
  .print-content .hljs-addition { color: #d73a49; }
  .print-content .hljs-number,
  .print-content .hljs-string,
  .print-content .hljs-meta .hljs-meta-string,
  .print-content .hljs-literal,
  .print-content .hljs-doctag,
  .print-content .hljs-regexp { color: #032f62; }
  .print-content .hljs-title,
  .print-content .hljs-section,
  .print-content .hljs-name,
  .print-content .hljs-selector-id,
  .print-content .hljs-selector-class { color: #6f42c1; }
  .print-content .hljs-attribute,
  .print-content .hljs-attr,
  .print-content .hljs-variable,
  .print-content .hljs-template-variable,
  .print-content .hljs-class .hljs-title,
  .print-content .hljs-type { color: #005cc5; }
  .print-content .hljs-symbol,
  .print-content .hljs-bullet,
  .print-content .hljs-subst,
  .print-content .hljs-meta,
  .print-content .hljs-meta .hljs-keyword,
  .print-content .hljs-selector-attr,
  .print-content .hljs-selector-pseudo,
  .print-content .hljs-link { color: #e36209; }
  .print-content .hljs-built_in,
  .print-content .hljs-deletion { color: #22863a; }
  .print-content .hljs-formula { background: #f0fff4; }
  .print-content .hljs-emphasis { font-style: italic; }
  .print-content .hljs-strong { font-weight: bold; }

  /* Task lists */
  .print-content ul.task-list {
    list-style: none;
    padding-left: 0;
    margin: 0.5em 0;
  }
  .print-content li.task-item {
    display: flex;
    align-items: flex-start;
    margin: 0.25em 0;
  }
  .print-content li.task-item .task-checkbox {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    min-width: 16px;
    border: 2px solid #666;
    border-radius: 3px;
    margin-right: 8px;
    margin-top: 2px;
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1;
  }
  .print-content li.task-item .task-content {
    flex: 1;
  }
  .print-content li.task-item .task-content p {
    margin: 0;
    display: inline;
  }
  /* Unchecked - empty box */
  .print-content li.task-item.task-item--unchecked .task-checkbox {
    background-color: transparent;
  }
  /* Checked - green with checkmark */
  .print-content li.task-item.task-item--checked .task-checkbox {
    background-color: #4caf50;
    border-color: #4caf50;
    color: #ffffff;
  }
  .print-content li.task-item.task-item--checked .task-content {
    text-decoration: line-through;
    opacity: 0.6;
    color: #666;
  }
  /* Cancelled/Nope - red with X */
  .print-content li.task-item.task-item--nope .task-checkbox {
    background-color: #f44336;
    border-color: #f44336;
    color: #ffffff;
  }
  .print-content li.task-item.task-item--nope .task-content {
    text-decoration: line-through;
    opacity: 0.6;
    color: #666;
  }

  /* Tables */
  .print-content table.print-table {
    border-collapse: collapse;
    width: 100%;
    margin: 1em 0;
  }
  .print-content table.print-table th,
  .print-content table.print-table td {
    border: 1px solid #333;
    padding: 0.5em;
    text-align: left;
  }
  .print-content table.print-table th {
    background-color: #f0f0f0;
    font-weight: 600;
  }
  .print-content table.print-table th p,
  .print-content table.print-table td p {
    margin: 0;
  }

  /* Hashtags */
  .print-content .hashtag {
    color: #1976d2;
    font-weight: 500;
  }

  /* Images */
  .print-content img {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 1em 0;
  }

  /* Blockquotes */
  .print-content blockquote {
    margin: 1em 0;
    padding-left: 1em;
    border-left: 3px solid #ccc;
    color: #555;
  }

  /* Lists */
  .print-content ul, .print-content ol {
    margin: 0.5em 0;
    padding-left: 1.5em;
  }
  .print-content li {
    margin: 0.25em 0;
  }

  /* Link chips */
  .print-content .link-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background-color: #e3f2fd;
    border: 1px solid #90caf9;
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.9em;
    color: #1565c0;
    text-decoration: none;
  }
  .print-content .link-chip-icon {
    font-size: 0.8em;
  }
  .print-content .link-chip-text {
    font-weight: 500;
  }
  .print-content .link-chip-domain {
    color: #666;
    font-size: 0.85em;
  }
  .print-content .print-link {
    color: #1565c0;
    text-decoration: underline;
  }

  /* Task link chips */
  .print-content .task-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: 1px solid #ccc;
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.9em;
    background-color: rgba(0, 0, 0, 0.03);
    max-width: 400px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .print-content .task-link-slug {
    font-weight: 600;
    font-size: 0.85em;
    color: #555;
  }
  .print-content .task-link-state {
    font-size: 0.75em;
    font-weight: 600;
    color: white;
    padding: 1px 5px;
    border-radius: 3px;
  }
  .print-content .task-link-title {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Folder link chips */
  .print-content .folder-link {
    display: inline;
    background-color: rgba(88, 86, 214, 0.08);
    border: 1px solid rgba(88, 86, 214, 0.3);
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.9em;
    color: #5856d6;
    font-weight: 500;
  }
  .print-content .folder-link-icon {
    margin-right: 3px;
    font-size: 0.85em;
  }

  /* Inter-note link chips */
  .print-content .inter-note-link {
    display: inline;
    background-color: #fff3e0;
    border: 1px solid #ffcc80;
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.9em;
    color: #e65100;
    font-weight: 500;
  }

  /* Date chips - inherit font styles to support marks (bold, italic, etc.) */
  .print-content .date-chip {
    display: inline;
    background-color: #f3e5f5;
    border: 1px solid #ce93d8;
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.9em;
    color: #7b1fa2;
    font-weight: inherit;
    font-style: inherit;
    text-decoration: inherit;
  }

  /* oEmbed unfurl cards */
  .print-content .unfurl-card {
    display: flex;
    border: 1px solid #ddd;
    border-radius: 8px;
    overflow: hidden;
    margin: 1em 0;
    background-color: #fafafa;
    max-width: 600px;
  }
  .print-content .unfurl-thumbnail {
    flex-shrink: 0;
    width: 120px;
    min-height: 80px;
    background-color: #eee;
  }
  .print-content .unfurl-thumbnail img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    margin: 0;
  }
  .print-content .unfurl-content {
    flex: 1;
    padding: 12px;
    min-width: 0;
  }
  .print-content .unfurl-title {
    font-weight: 600;
    font-size: 1em;
    color: #333;
    margin-bottom: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .print-content .unfurl-description {
    font-size: 0.85em;
    color: #666;
    margin-bottom: 8px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .print-content .unfurl-meta {
    font-size: 0.75em;
    color: #888;
  }
  .print-content .unfurl-provider {
    font-weight: 500;
    margin-right: 8px;
  }
  .print-content .unfurl-url {
    color: #999;
    word-break: break-all;
  }

  /* Comment highlights and superscripts */
  .print-content .comment-highlight {
    background-color: #fff59d;
    padding: 0 2px;
    border-radius: 2px;
  }
  .print-content .comment-ref {
    color: #1976d2;
    font-weight: 600;
    font-size: 0.75em;
    margin-left: 1px;
  }

  /* Comment endnotes section */
  .print-content .comment-endnotes {
    margin-top: 2em;
    padding-top: 1em;
  }
  .print-content .endnotes-separator {
    border: none;
    border-top: 1px solid #ccc;
    margin-bottom: 1em;
  }
  .print-content .endnotes-title {
    font-size: 14pt;
    font-weight: 600;
    margin: 0 0 1em 0;
    color: #333;
  }
  .print-content .endnote-item {
    margin-bottom: 1.5em;
  }
  .print-content .endnote-header {
    font-size: 0.95em;
    color: #555;
    margin-bottom: 0.5em;
  }
  .print-content .endnote-header strong {
    color: #1976d2;
    font-size: 1.1em;
  }
  .print-content .endnote-content {
    margin-left: 1em;
    margin-bottom: 0.5em;
  }
  .print-content .endnote-author {
    font-weight: 500;
    color: #333;
    margin-bottom: 0.25em;
  }
  .print-content .endnote-timestamp {
    font-weight: 400;
    color: #888;
    font-size: 0.85em;
    margin-left: 0.5em;
  }
  .print-content .endnote-text {
    color: #333;
    line-height: 1.4;
  }
  .print-content .endnote-replies {
    margin-left: 2em;
    margin-top: 0.5em;
    padding-left: 1em;
    border-left: 2px solid #e0e0e0;
  }
  .print-content .endnote-reply {
    margin-bottom: 0.75em;
  }

  /* Print-specific page break rules */
  @media print {
    body {
      background-color: white !important;
      color: black !important;
      color-scheme: light;
    }
    .print-preview-header {
      display: none !important;
    }
    .print-content h1, .print-content h2, .print-content h3,
    .print-content h4, .print-content h5, .print-content h6 {
      page-break-after: avoid;
      break-after: avoid;
    }
    .print-content pre, .print-content blockquote,
    .print-content table, .print-content img {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .print-content img {
      max-height: 8in;
      object-fit: contain;
    }
    .print-content p {
      orphans: 3;
      widows: 3;
    }
  }
`;

/** Paper width and height for preview display */
const PAPER_DIMENSIONS: Record<PaperSize, { width: string; minHeight: string }> = {
  letter: { width: '8.5in', minHeight: '11in' },
  a4: { width: '210mm', minHeight: '297mm' },
};

/** Unit label for each paper size */
const MARGIN_UNIT: Record<PaperSize, string> = {
  letter: 'in',
  a4: 'mm',
};

/** Reasonable max margin per paper size */
const MARGIN_MAX: Record<PaperSize, number> = {
  letter: 3,
  a4: 75,
};

/** Task-link pattern [[T:taskId|title]], matching TASK_LINK_PATTERN from @notecove/shared. */
const TASK_LINK_PATTERN = /\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|[^\]]+(?:\][^\]]+)*\]\]/g;

/** Matches an unresolved local-image placeholder left by generatePrintHtml. */
const UNRESOLVED_IMAGE_PATTERN = /data-image-id="([^"]+)"\s+data-sd-id="([^"]+)"\s+src=""/g;

/**
 * Thrown for the specific, user-meaningful load failures below. Safe to surface verbatim in
 * the UI, unlike an arbitrary caught error (e.g. an IPC rejection), whose message may contain
 * internal detail not meant for display — those are logged via console.error and shown as a
 * generic message instead (see the loadContent catch block).
 */
class PrintTargetLoadError extends Error {}

/** Fetches the body content (and, for tasks, metadata) to print. */
async function fetchPrintTargetContent(
  noteId: string | undefined,
  taskId: string | undefined
): Promise<{ content: JSONContent; taskMetadata: TaskCache | null }> {
  if (taskId) {
    const [tasks, task] = await Promise.all([
      window.electronAPI.export.getTasksForExport([taskId]),
      window.electronAPI.task.get(taskId),
    ]);
    const taskForExport = tasks[0];
    if (!taskForExport) {
      throw new PrintTargetLoadError('Task not found');
    }
    return { content: taskForExport.content as JSONContent, taskMetadata: task };
  }
  if (noteId) {
    const notes = await window.electronAPI.export.getNotesForExport([noteId]);
    const note = notes[0];
    if (!note) {
      throw new PrintTargetLoadError('Note not found');
    }
    return { content: note.content as JSONContent, taskMetadata: null };
  }
  throw new PrintTargetLoadError('No note or task specified for print preview');
}

/** Fetches comment threads (with replies) for endnote rendering. */
async function fetchCommentsForPrint(printTargetId: string): Promise<CommentThreadForPrint[]> {
  const threads = await window.electronAPI.comment.getThreads(printTargetId);
  return Promise.all(
    threads.map(async (thread) => {
      const replies = await window.electronAPI.comment.getReplies(printTargetId, thread.id);
      return {
        id: thread.id,
        content: commentPlainText(thread),
        hasContent: commentHasContent(thread),
        originalText: thread.originalText,
        authorName: thread.authorName,
        authorHandle: thread.authorHandle,
        created: thread.created,
        resolved: thread.resolved,
        replies: replies.map((reply) => ({
          id: reply.id,
          threadId: reply.threadId,
          content: commentPlainText(reply),
          hasContent: commentHasContent(reply),
          authorName: reply.authorName,
          authorHandle: reply.authorHandle,
          created: reply.created,
        })),
      };
    })
  );
}

/** Collects task IDs referenced via [[T:id|title]] links anywhere in the content tree. */
function collectTaskLinkIds(content: JSONContent): Set<string> {
  const taskIds = new Set<string>();
  const walkTextNodes = (node: JSONContent): void => {
    if (node.type === 'text' && node.text) {
      let m;
      const re = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);
      while ((m = re.exec(node.text)) !== null) {
        if (m[1]) taskIds.add(m[1]);
      }
    }
    if (node.content) {
      for (const child of node.content) walkTextNodes(child);
    }
  };
  walkTextNodes(content);
  return taskIds;
}

/** Pre-fetches live task data (slug/state/title) for task-link chip rendering. */
async function fetchTaskLinkData(taskIds: Set<string>): Promise<Map<string, TaskDataForPrint>> {
  const taskData = new Map<string, TaskDataForPrint>();
  await Promise.all(
    Array.from(taskIds).map(async (id) => {
      try {
        const task = await window.electronAPI.task.get(id);
        if (task && !task.deleted) {
          taskData.set(id, {
            slug: task.slug.short,
            stateName: task.stateName,
            stateColor: task.stateColor,
            title: task.title,
          });
        }
      } catch {
        // Task not found or deleted — will use fallback rendering
      }
    })
  );
  return taskData;
}

/**
 * Resolves local-image placeholders (data-image-id/data-sd-id with an empty src) left by
 * generatePrintHtml into data URLs. Tries the Phase 12 media API first (handles mediaRef IDs
 * like "notes_{noteId}_{attachmentId}"), then falls back through thumbnail and legacy image
 * API for hash-based IDs.
 */
async function resolveImagesInHtml(html: string): Promise<string> {
  const imagesToResolve: { imageId: string; sdId: string }[] = [];
  let imageMatch;
  const re = new RegExp(UNRESOLVED_IMAGE_PATTERN.source, UNRESOLVED_IMAGE_PATTERN.flags);
  while ((imageMatch = re.exec(html)) !== null) {
    const imageId = imageMatch[1];
    const sdId = imageMatch[2];
    if (imageId && sdId) {
      imagesToResolve.push({ imageId, sdId });
    }
  }

  let resolved = html;
  for (const { imageId, sdId } of imagesToResolve) {
    try {
      let dataUrl: string | null = null;

      const mediaResult = await window.electronAPI.media.getByRef(sdId, imageId);
      if (mediaResult) {
        dataUrl = mediaResult.dataUrl;
      } else {
        dataUrl = await window.electronAPI.thumbnail.getDataUrl(sdId, imageId);
        if (!dataUrl) {
          dataUrl = await window.electronAPI.image.getDataUrl(sdId, imageId);
        }
      }

      if (dataUrl) {
        resolved = resolved.replace(
          `data-image-id="${imageId}" data-sd-id="${sdId}" src=""`,
          `data-image-id="${imageId}" data-sd-id="${sdId}" src="${dataUrl}"`
        );
      } else {
        console.warn('[PrintPreview] Image not found:', imageId);
      }
    } catch (imgErr) {
      console.warn('[PrintPreview] Failed to load image:', imageId, imgErr);
    }
  }
  return resolved;
}

/**
 * PrintPreviewWindow displays a print-ready view of a note.
 *
 * Features:
 * - Paper size selector (Letter / A4, defaulting to system locale)
 * - Configurable margin (uniform, in inches or mm)
 * - Page numbers toggle ("Page X of Y", bottom center)
 * - Resolved comments toggle
 * - Print button (triggers window.print())
 * - Close button
 * - Accurate on-screen margin representation
 */
export function PrintPreviewWindow({
  noteId,
  taskId,
}: PrintPreviewWindowProps): React.ReactElement {
  const [includeResolvedComments, setIncludeResolvedComments] = useState(false);
  const [loading, setLoading] = useState(true);
  const [printHtml, setPrintHtml] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [taskMetadata, setTaskMetadata] = useState<TaskCache | null>(null);

  // Print page options
  const [paperSize, setPaperSize] = useState<PaperSize>(getDefaultPaperSize);
  const [margin, setMargin] = useState<number>(() => getDefaultMargin(getDefaultPaperSize()));
  const [showPageNumbers, setShowPageNumbers] = useState(true);

  // Generated @page CSS (memoized to avoid thrashing)
  const pageCss = useMemo<string>(() => {
    const options: PrintPageOptions = { paperSize, margin, showPageNumbers };
    return getPageCss(options);
  }, [paperSize, margin, showPageNumbers]);

  // When paper size changes, reset margin to the new default
  const handlePaperSizeChange = useCallback((newSize: PaperSize) => {
    setPaperSize(newSize);
    setMargin(getDefaultMargin(newSize));
  }, []);

  const { width: paperWidth, minHeight: paperMinHeight } = PAPER_DIMENSIONS[paperSize];
  const marginUnit = MARGIN_UNIT[paperSize];
  const marginMax = MARGIN_MAX[paperSize];
  const marginCssValue = `${margin}${marginUnit}`;

  // Load note/task content and generate print HTML. gh#104 review: this effect can be
  // superseded mid-flight (noteId/taskId/includeResolvedComments changing again before the
  // previous run's awaits resolve, e.g. a pooled window reconfigured while loading); the
  // `cancelled` guard below ensures a stale run never overwrites state set by a newer one.
  useEffect(() => {
    let cancelled = false;

    const loadContent = async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);

        const printTargetId = taskId ?? noteId;
        if (!printTargetId) {
          throw new Error('No note or task specified for print preview');
        }

        const [{ content, taskMetadata: loadedTaskMetadata }, comments] = await Promise.all([
          fetchPrintTargetContent(noteId, taskId),
          fetchCommentsForPrint(printTargetId),
        ]);

        const taskIds = collectTaskLinkIds(content);
        const taskData = await fetchTaskLinkData(taskIds);

        const html = generatePrintHtml(content, comments, {
          includeResolvedComments,
          taskData,
        });
        const resolvedHtml = await resolveImagesInHtml(html);

        if (cancelled) return;
        setTaskMetadata(loadedTaskMetadata);
        setPrintHtml(resolvedHtml);
        setLoading(false);
      } catch (err) {
        console.error('[PrintPreview] Failed to load content:', err);
        if (cancelled) return;
        setError(err instanceof PrintTargetLoadError ? err.message : 'Failed to load content');
        setLoading(false);
      }
    };

    void loadContent();

    return () => {
      cancelled = true;
    };
  }, [noteId, taskId, includeResolvedComments]);

  // Handle print button click
  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // Handle close button click
  const handleClose = useCallback(() => {
    window.close();
  }, []);

  return (
    <Box
      sx={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'grey.100',
      }}
    >
      {/* Inject print styles and dynamic @page rule */}
      <style>{printStyles}</style>
      <style>{pageCss}</style>

      {/* Header bar - hidden when printing */}
      <Box
        className="print-preview-header"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          py: 1,
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
          flexWrap: 'wrap',
          gap: 1,
          '@media print': {
            display: 'none',
          },
        }}
      >
        {/* Left side: page options */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6" component="h1">
            Print Preview
          </Typography>

          {/* Paper size selector */}
          <Select
            value={paperSize}
            onChange={(e) => {
              handlePaperSizeChange(e.target.value);
            }}
            size="small"
            inputProps={{ 'data-testid': 'paper-size-select' }}
            SelectDisplayProps={
              {
                'data-testid': 'paper-size-select',
                'aria-label': 'Paper size',
              } as React.HTMLAttributes<HTMLDivElement>
            }
          >
            <MenuItem value="letter">Letter (8.5 × 11 in)</MenuItem>
            <MenuItem value="a4">A4 (210 × 297 mm)</MenuItem>
          </Select>

          {/* Margin input */}
          <TextField
            type="number"
            label="Margins"
            value={margin}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (!isNaN(val) && val >= 0 && val <= marginMax) {
                setMargin(val);
              }
            }}
            size="small"
            slotProps={{
              htmlInput: {
                min: 0,
                max: marginMax,
                step: paperSize === 'letter' ? 0.1 : 1,
                'data-testid': 'margin-input',
              },
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <span data-testid="margin-unit">{marginUnit}</span>
                  </InputAdornment>
                ),
              },
            }}
            sx={{ width: 120 }}
          />

          {/* Page numbers toggle */}
          <FormControlLabel
            control={
              <Checkbox
                checked={showPageNumbers}
                onChange={(e) => {
                  setShowPageNumbers(e.target.checked);
                }}
                size="small"
                data-testid="page-numbers-checkbox"
              />
            }
            label="Page numbers"
          />

          {/* Resolved comments toggle */}
          <FormControlLabel
            control={
              <Checkbox
                checked={includeResolvedComments}
                onChange={(e) => {
                  setIncludeResolvedComments(e.target.checked);
                }}
                size="small"
              />
            }
            label="Include resolved comments"
          />
        </Box>

        {/* Right side: action buttons */}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button
            variant="contained"
            startIcon={<PrintIcon />}
            onClick={handlePrint}
            disabled={loading || !!error}
          >
            Print
          </Button>
          <Button variant="outlined" startIcon={<CloseIcon />} onClick={handleClose}>
            Close
          </Button>
        </Box>
      </Box>

      {/* Preview content area */}
      <Box
        sx={{
          flex: 1,
          overflow: 'auto',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-start',
          py: 3,
          '@media print': {
            overflow: 'visible',
            py: 0,
          },
        }}
      >
        {loading ? (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
            <CircularProgress />
          </Box>
        ) : error ? (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
            <Typography color="error">{error}</Typography>
          </Box>
        ) : (
          <Box
            sx={{
              // Show full paper size with margin as padding to accurately represent layout
              width: paperWidth,
              minHeight: paperMinHeight,
              bgcolor: 'background.paper',
              boxShadow: 3,
              p: marginCssValue,
              mb: 3,
              boxSizing: 'border-box',
              // When printing: padding is handled by @page margin rule
              '@media print': {
                width: '100%',
                minHeight: 'unset',
                height: 'auto',
                boxShadow: 'none',
                p: 0,
                mb: 0,
              },
            }}
          >
            {taskMetadata && (
              <Box
                sx={{
                  mb: 2,
                  pb: 2,
                  borderBottom: 1,
                  borderColor: 'divider',
                }}
              >
                <Typography component="h2" variant="h5" sx={{ mb: 1 }}>
                  {taskMetadata.title}
                </Typography>
                <Box
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}
                  aria-label="Task metadata"
                >
                  <Chip
                    size="small"
                    variant="outlined"
                    label={taskMetadata.stateName}
                    aria-label={`State: ${taskMetadata.stateName}`}
                    icon={
                      // A color dot rather than white-on-stateColor text: stateColor is
                      // arbitrary and user-chosen, so white text over it can fail WCAG
                      // contrast (matches the dot pattern in TaskDetailMetadata).
                      <Box
                        component="span"
                        aria-hidden="true"
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          bgcolor: taskMetadata.stateColor,
                          ml: '10px',
                        }}
                      />
                    }
                  />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={PRIORITY_LABELS[taskMetadata.priority]}
                    aria-label={`Priority: ${PRIORITY_LABELS[taskMetadata.priority]}`}
                  />
                  {taskMetadata.assigneeId && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={taskMetadata.assigneeId}
                      aria-label={`Assignee: ${taskMetadata.assigneeId}`}
                    />
                  )}
                  <Chip
                    size="small"
                    variant="outlined"
                    label={taskMetadata.projectSlugPrefix}
                    aria-label={`Project: ${taskMetadata.projectSlugPrefix}`}
                  />
                  {taskMetadata.typeNames.map((typeName) => (
                    <Chip
                      key={typeName}
                      size="small"
                      variant="outlined"
                      label={typeName}
                      aria-label={`Type: ${typeName}`}
                    />
                  ))}
                </Box>
              </Box>
            )}
            <Box className="print-content" dangerouslySetInnerHTML={{ __html: printHtml }} />
          </Box>
        )}
      </Box>
    </Box>
  );
}
