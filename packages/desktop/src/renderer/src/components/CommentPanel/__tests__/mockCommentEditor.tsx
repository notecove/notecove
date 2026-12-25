/* eslint-disable jsx-a11y/no-autofocus -- test double mirrors the autoFocus prop of the real component */
/**
 * Test double for CommentEditor: a plain textarea that emits CommentDraft values,
 * so panel tests can type without a real TipTap/ProseMirror instance.
 * Use with: jest.mock('<path>/CommentEditor', () => require('<path>/mockCommentEditor'));
 */

import { useEffect, useRef, useState } from 'react';

interface Draft {
  contentJson: string;
  plainText: string;
  isEmpty: boolean;
}

function textOf(contentJson: string | null | undefined, fallback: string | undefined): string {
  if (contentJson) {
    try {
      const doc = JSON.parse(contentJson) as { content?: { content?: { text?: string }[] }[] };
      return (doc.content ?? [])
        .map((p) => (p.content ?? []).map((t) => t.text ?? '').join(''))
        .join('\n');
    } catch {
      // fall through to the legacy text
    }
  }
  return fallback ?? '';
}

export function draftFromText(text: string): Draft {
  return {
    contentJson: JSON.stringify({
      type: 'doc',
      content: text
        ? text
            .split('\n')
            .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
        : [{ type: 'paragraph' }],
    }),
    plainText: text,
    isEmpty: text.trim() === '',
  };
}

export const CommentEditor = ({
  initialContentJson,
  initialText,
  onChange,
  onSubmit,
  onEscape,
  placeholder,
  ariaLabel,
  autoFocus,
  disabled,
}: {
  initialContentJson?: string | null;
  initialText?: string;
  onChange?: (d: Draft) => void;
  onSubmit?: () => void;
  onEscape?: () => void;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  itemId?: string | null;
  itemType?: 'note' | 'task' | 'channel';
  minRows?: number;
  maxRows?: number;
  sx?: object;
}) => {
  const [value, setValue] = useState(() => textOf(initialContentJson, initialText));
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Like the real editor, report the initial state on mount
  useEffect(() => {
    onChangeRef.current?.(draftFromText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <textarea
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      disabled={disabled}
      onChange={(e) => {
        setValue(e.target.value);
        onChange?.(draftFromText(e.target.value));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSubmit?.();
        if (e.key === 'Escape') onEscape?.();
      }}
    />
  );
};
