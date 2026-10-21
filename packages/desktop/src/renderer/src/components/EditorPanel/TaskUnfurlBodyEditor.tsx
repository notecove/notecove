/**
 * Read-only embedded body editor rendered inside an unfurled task-link card (GH #57, Step 6).
 *
 * Mounted lazily - the parent card only renders this component while expanded with a live
 * task - and torn down completely on unmount (Y.Doc GC'd, note:updated unsubscribed,
 * note.unload() called, EditorView destroyed by useEditor's own cleanup), via
 * useTaskUnfurlBodySync.
 */

import { useState, useMemo } from 'react';
import { Box } from '@mui/material';
import { useEditor, EditorContent } from '@tiptap/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor extensions require Yjs types
import * as Y from 'yjs';
import { getTaskUnfurlBodyExtensions } from './getTaskUnfurlBodyExtensions';
import { useTaskUnfurlBodySync } from './useTaskUnfurlBodySync';

export interface TaskUnfurlBodyEditorProps {
  taskId: string;
}

export function TaskUnfurlBodyEditor({ taskId }: TaskUnfurlBodyEditorProps) {
  const [yDoc] = useState(() => new Y.Doc({ guid: taskId }));
  const extensions = useMemo(() => getTaskUnfurlBodyExtensions(yDoc, taskId), [yDoc, taskId]);

  const editor = useEditor(
    {
      editable: false,
      extensions,
      // This is a permanently read-only preview, not an input - override TipTap's default
      // role="textbox" (which axe's aria-input-field-name rule requires a name for).
      editorProps: {
        attributes: {
          role: 'document',
          'aria-label': 'Task description',
        },
      },
    },
    []
  );

  useTaskUnfurlBodySync(taskId, yDoc);

  if (!editor) {
    return null;
  }

  return (
    <Box
      data-testid="task-unfurl-body"
      sx={{
        '& .ProseMirror': {
          outline: 'none',
          // This card is a node view mounted inside the host note's own editor DOM, so
          // the host editor's `.ProseMirror` descendant-selector rules (tipTapEditorStyles.ts:
          // scroll-past-end paddingBottom: 50vh, minHeight: 100%) match this nested,
          // unrelated editor too. Both selectors have equal specificity, so without
          // !important here the outcome would depend on emotion's insertion order.
          // Reset them so a short body doesn't reserve a huge empty scrollable area (GH #57).
          minHeight: '0 !important',
          paddingBottom: '0 !important',
        },
        maxHeight: 160,
        overflowY: 'auto',
        fontSize: '0.8125rem',
      }}
    >
      <EditorContent editor={editor} />
    </Box>
  );
}
