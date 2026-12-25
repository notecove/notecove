/**
 * Comment thread building blocks shared by `CommentPanel` (notes) and
 * `TaskCommentsSection` (tasks).
 *
 * Both components render comment threads for their respective item type, but
 * diverge in surrounding chrome (note threads support resolve/orphan/anchor
 * quoting that task threads don't have). The pieces that must otherwise stay
 * byte-for-byte identical — the `commentHasContent` read-view gate and the
 * `itemId`/`itemType`-aware `CommentEditor` wiring for editing and replying —
 * are centralized here instead.
 */

import React, { useMemo } from 'react';
import { Box, Button, Typography } from '@mui/material';
import type { CommentContentFields } from '@notecove/shared/comments';
import { commentHasContent } from '@notecove/shared/comments';
import { RichCommentContent } from './RichCommentContent';
import { CommentEditor, type CommentDraft } from './CommentEditor';

interface ThreadContentViewProps {
  thread: CommentContentFields;
  itemId: string | null | undefined;
  itemType: 'note' | 'task';
  onOpenNote?: (noteId: string, headingId?: string) => void;
  onOpenTask?: (taskId: string) => void;
}

/** Read-view gate: renders the comment's rich content, or an empty-state message. */
export const ThreadContentView: React.FC<ThreadContentViewProps> = ({
  thread,
  itemId,
  itemType,
  onOpenNote,
  onOpenTask,
}) => {
  // Avoid re-parsing contentJson on every render of a thread list (it only
  // needs to change when the comment's own content changes).
  const hasContent = useMemo(() => commentHasContent(thread), [thread.content, thread.contentJson]); // eslint-disable-line react-hooks/exhaustive-deps -- intentionally keyed on content/contentJson only
  if (!hasContent) {
    return (
      <Typography variant="body2" sx={{ opacity: 0.6, fontStyle: 'italic' }}>
        No comment text
      </Typography>
    );
  }
  return (
    <RichCommentContent
      content={thread.content}
      contentJson={thread.contentJson}
      itemId={itemId}
      itemType={itemType}
      {...(onOpenNote && { onOpenNote })}
      {...(onOpenTask && { onOpenTask })}
    />
  );
};

interface ThreadEditFormProps {
  thread: { contentJson?: string | null | undefined; content: string };
  itemId: string | null | undefined;
  itemType: 'note' | 'task';
  onChange: (draft: CommentDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  hasContent: boolean;
}

/** Inline edit composer for an existing comment, with Save/Cancel actions. */
export const ThreadEditForm: React.FC<ThreadEditFormProps> = ({
  thread,
  itemId,
  itemType,
  onChange,
  onSave,
  onCancel,
  hasContent,
}) => (
  <Box>
    <CommentEditor
      initialContentJson={thread.contentJson}
      initialText={thread.content}
      onChange={onChange}
      onSubmit={onSave}
      onEscape={onCancel}
      itemId={itemId}
      itemType={itemType}
      placeholder="Edit comment... (@ mention, :emoji:, [[ link)"
      ariaLabel="Edit comment"
      minRows={2}
      maxRows={6}
      // Opened by a user action; moving focus to the field is the expected behavior
      // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
      autoFocus
      sx={{ mb: 1 }}
    />
    <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
      <Button size="small" onClick={onCancel}>
        Cancel
      </Button>
      <Button size="small" variant="contained" onClick={onSave} disabled={!hasContent}>
        Save
      </Button>
    </Box>
  </Box>
);

interface ThreadReplyFormProps {
  itemId: string | null | undefined;
  itemType: 'note' | 'task';
  onChange: (draft: CommentDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  hasContent: boolean;
}

/** Reply composer for a thread, with Reply/Cancel actions. */
export const ThreadReplyForm: React.FC<ThreadReplyFormProps> = ({
  itemId,
  itemType,
  onChange,
  onSubmit,
  onCancel,
  hasContent,
}) => (
  <Box sx={{ mt: 1 }}>
    <CommentEditor
      onChange={onChange}
      onSubmit={onSubmit}
      onEscape={onCancel}
      itemId={itemId}
      itemType={itemType}
      placeholder="Write a reply... (@ mention, :emoji:, [[ link)"
      ariaLabel="Reply"
      minRows={2}
      maxRows={6}
      // Opened by a user action; moving focus to the field is the expected behavior
      // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
      autoFocus
      sx={{ mb: 1 }}
    />
    <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
      <Button size="small" onClick={onCancel}>
        Cancel
      </Button>
      <Button size="small" variant="contained" onClick={onSubmit} disabled={!hasContent}>
        Reply
      </Button>
    </Box>
  </Box>
);
