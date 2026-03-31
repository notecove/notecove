/**
 * CommentTextField Component
 *
 * A contenteditable-based multiline input for comments.
 * Supports three autocomplete triggers:
 *   @  → MentionAutocomplete
 *   :  → EmojiAutocomplete (via Popper)
 *   [[ → CommentLinkAutocomplete (notes and tasks)
 *
 * Also handles inline emoji rendering (unicode chars + custom img spans),
 * auto-converting completed :shortcode: patterns, and paste stripping.
 */

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { Box, Popper, Paper } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { getEmojiRegistry } from '@notecove/shared';
import {
  EmojiAutocomplete,
  type EmojiAutocompleteRef,
  type EmojiItem,
} from '../EditorPanel/extensions/EmojiAutocomplete';
import {
  COMPLETED_SHORTCODE_RE,
  EMOJI_TRIGGER_RE,
  createCustomEmojiSpan,
  serializeContent,
  renderValueToDom,
  getCursorContext,
  replaceTextRangeWithContent,
} from '../EmojiTextField/emoji-content-editable-utils';
import { MentionAutocomplete, type MentionUser } from './MentionAutocomplete';
import {
  CommentLinkAutocomplete,
  type NoteSuggestion,
  type TaskSuggestion,
} from './CommentLinkAutocomplete';

// ── Trigger detection ─────────────────────────────────────────────────────────

const MENTION_RE = /@(\w*)$/;
const LINK_TASK_RE = /\[\[[Tt]:([^\]\n]*)$/;
const LINK_NOTE_RE = /\[\[(?![Tt]:)([^\]\n]*)$/;

type ActiveTrigger =
  | { type: 'emoji'; query: string }
  | { type: 'mention'; query: string }
  | { type: 'link'; query: string; isTask: boolean }
  | null;

// ── Props ─────────────────────────────────────────────────────────────────────

interface CommentTextFieldProps {
  value: string;
  onChange: (value: string) => void;
  onEscape?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  minRows?: number;
  maxRows?: number;
  size?: 'small' | 'medium';
  sx?: SxProps<Theme>;
}

interface CommentTextFieldHandle {
  focus: () => void;
}

// ── Component ─────────────────────────────────────────────────────────────────

export const CommentTextField = forwardRef<CommentTextFieldHandle, CommentTextFieldProps>(
  function CommentTextField(
    {
      value,
      onChange,
      onEscape,
      placeholder,
      autoFocus = false,
      disabled = false,
      minRows = 2,
      maxRows,
      size = 'small',
      sx,
    },
    ref
  ) {
    const theme = useTheme();
    const containerRef = useRef<HTMLDivElement>(null);
    const [isFocused, setIsFocused] = useState(false);
    const [activeTrigger, setActiveTrigger] = useState<ActiveTrigger>(null);

    // Track the trigger node and start offset for replacement
    const activeTriggerNodeRef = useRef<Text | null>(null);
    const activeTriggerStartRef = useRef<number>(-1);

    // Emoji autocomplete state
    const [emojiItems, setEmojiItems] = useState<EmojiItem[]>([]);
    const emojiRef = useRef<EmojiAutocompleteRef | null>(null);

    // Track last synced value to avoid redundant DOM updates
    const lastSyncedValueRef = useRef<string>(value);

    // Expose focus method to parent
    useImperativeHandle(ref, () => ({
      focus: () => {
        containerRef.current?.focus();
      },
    }));

    const clearActiveTrigger = useCallback(() => {
      setActiveTrigger(null);
      setEmojiItems([]);
      activeTriggerNodeRef.current = null;
      activeTriggerStartRef.current = -1;
    }, []);

    // Sync value prop → DOM when value differs from last emitted onChange
    useEffect(() => {
      if (!containerRef.current) return;
      if (value === lastSyncedValueRef.current) return;

      lastSyncedValueRef.current = value;
      renderValueToDom(containerRef.current, value, (sc) => getEmojiRegistry().get(sc));
    }, [value]);

    // Auto-focus on mount
    useEffect(() => {
      if (autoFocus) {
        containerRef.current?.focus();
      }
    }, [autoFocus]);

    // Initial render: populate contenteditable from value prop
    useEffect(() => {
      if (!containerRef.current) return;
      renderValueToDom(containerRef.current, value, (sc) => getEmojiRegistry().get(sc));
      lastSyncedValueRef.current = value;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // only on mount

    // Helper to get triggerEnd from current cursor position
    const getTriggerEnd = useCallback((): number => {
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      return range?.startContainer === activeTriggerNodeRef.current
        ? range.startOffset
        : (activeTriggerNodeRef.current?.length ?? 0);
    }, []);

    const handleInput = useCallback(() => {
      const container = containerRef.current;
      if (!container) return;

      const ctx = getCursorContext();

      if (ctx) {
        const { textBeforeCursor, textNode, offsetInNode } = ctx;

        // Check if the user just completed a shortcode (e.g. typed the closing ':')
        const completedMatch = COMPLETED_SHORTCODE_RE.exec(textBeforeCursor);
        if (completedMatch) {
          const matchedShortcode = completedMatch[1];
          const registry = getEmojiRegistry();
          const emoji = matchedShortcode ? registry.get(matchedShortcode) : undefined;

          if (emoji && matchedShortcode) {
            const start = offsetInNode - completedMatch[0].length;
            if (emoji.imageUrl) {
              const span = createCustomEmojiSpan(emoji, matchedShortcode);
              replaceTextRangeWithContent(textNode, start, offsetInNode, span, true);
            } else if (emoji.unicode) {
              replaceTextRangeWithContent(
                textNode,
                start,
                offsetInNode,
                `${emoji.unicode} `,
                false
              );
            }
            const serialized = serializeContent(container);
            lastSyncedValueRef.current = serialized;
            onChange(serialized);
            clearActiveTrigger();
            return;
          }
        }

        // Detect triggers in priority order: link > mention > emoji
        const taskMatch = LINK_TASK_RE.exec(textBeforeCursor);
        if (taskMatch?.index !== undefined) {
          activeTriggerNodeRef.current = textNode;
          activeTriggerStartRef.current = taskMatch.index;
          setActiveTrigger({ type: 'link', query: taskMatch[1] ?? '', isTask: true });
          setEmojiItems([]);
        } else {
          const noteMatch = LINK_NOTE_RE.exec(textBeforeCursor);
          if (noteMatch?.index !== undefined) {
            activeTriggerNodeRef.current = textNode;
            activeTriggerStartRef.current = noteMatch.index;
            setActiveTrigger({ type: 'link', query: noteMatch[1] ?? '', isTask: false });
            setEmojiItems([]);
          } else {
            const mentionMatch = MENTION_RE.exec(textBeforeCursor);
            if (mentionMatch?.index !== undefined) {
              activeTriggerNodeRef.current = textNode;
              activeTriggerStartRef.current = mentionMatch.index;
              setActiveTrigger({ type: 'mention', query: mentionMatch[1] ?? '' });
              setEmojiItems([]);
            } else {
              const triggerMatch = EMOJI_TRIGGER_RE.exec(textBeforeCursor);
              const query = triggerMatch?.[1] ?? '';
              if (triggerMatch && query.length > 0) {
                activeTriggerNodeRef.current = textNode;
                activeTriggerStartRef.current = offsetInNode - triggerMatch[0].length;

                const results = getEmojiRegistry().search(query, 20);
                const items: EmojiItem[] = results.map((r) => ({ ...r.emoji, score: r.score }));
                if (items.length > 0) {
                  setEmojiItems(items);
                  setActiveTrigger({ type: 'emoji', query });
                } else {
                  clearActiveTrigger();
                }
              } else {
                clearActiveTrigger();
              }
            }
          }
        }
      } else {
        clearActiveTrigger();
      }

      const serialized = serializeContent(container);
      lastSyncedValueRef.current = serialized;
      onChange(serialized);
    }, [onChange, clearActiveTrigger]);

    // ── Selection handlers ────────────────────────────────────────────────────

    const handleEmojiSelect = useCallback(
      ({ shortcode }: { shortcode: string }) => {
        const container = containerRef.current;
        if (!container) return;

        const triggerNode = activeTriggerNodeRef.current;
        const triggerStart = activeTriggerStartRef.current;
        if (!triggerNode || triggerStart < 0) {
          clearActiveTrigger();
          return;
        }

        const triggerEnd = getTriggerEnd();
        const registry = getEmojiRegistry();
        const emoji = registry.get(shortcode);

        if (emoji?.unicode) {
          replaceTextRangeWithContent(
            triggerNode,
            triggerStart,
            triggerEnd,
            `${emoji.unicode} `,
            false
          );
        } else if (emoji?.imageUrl) {
          const span = createCustomEmojiSpan(emoji, shortcode);
          replaceTextRangeWithContent(triggerNode, triggerStart, triggerEnd, span, true);
        } else {
          replaceTextRangeWithContent(
            triggerNode,
            triggerStart,
            triggerEnd,
            `:${shortcode}: `,
            false
          );
        }

        const serialized = serializeContent(container);
        lastSyncedValueRef.current = serialized;
        onChange(serialized);
        clearActiveTrigger();
      },
      [onChange, clearActiveTrigger, getTriggerEnd]
    );

    const handleMentionSelect = useCallback(
      (user: MentionUser) => {
        const container = containerRef.current;
        if (!container) return;

        const triggerNode = activeTriggerNodeRef.current;
        const triggerStart = activeTriggerStartRef.current;
        if (!triggerNode || triggerStart < 0) {
          clearActiveTrigger();
          return;
        }

        const triggerEnd = getTriggerEnd();
        replaceTextRangeWithContent(
          triggerNode,
          triggerStart,
          triggerEnd,
          `${user.handle} `,
          false
        );

        const serialized = serializeContent(container);
        lastSyncedValueRef.current = serialized;
        onChange(serialized);
        clearActiveTrigger();
      },
      [onChange, clearActiveTrigger, getTriggerEnd]
    );

    const handleNoteSelect = useCallback(
      (note: NoteSuggestion) => {
        const container = containerRef.current;
        if (!container) return;

        const triggerNode = activeTriggerNodeRef.current;
        const triggerStart = activeTriggerStartRef.current;
        if (!triggerNode || triggerStart < 0) {
          clearActiveTrigger();
          return;
        }

        const triggerEnd = getTriggerEnd();
        replaceTextRangeWithContent(
          triggerNode,
          triggerStart,
          triggerEnd,
          `[[${note.id}|${note.title}]] `,
          false
        );

        const serialized = serializeContent(container);
        lastSyncedValueRef.current = serialized;
        onChange(serialized);
        clearActiveTrigger();
      },
      [onChange, clearActiveTrigger, getTriggerEnd]
    );

    const handleTaskSelect = useCallback(
      (task: TaskSuggestion) => {
        const container = containerRef.current;
        if (!container) return;

        const triggerNode = activeTriggerNodeRef.current;
        const triggerStart = activeTriggerStartRef.current;
        if (!triggerNode || triggerStart < 0) {
          clearActiveTrigger();
          return;
        }

        const triggerEnd = getTriggerEnd();
        replaceTextRangeWithContent(
          triggerNode,
          triggerStart,
          triggerEnd,
          `[[T:${task.id}|${task.title}]] `,
          false
        );

        const serialized = serializeContent(container);
        lastSyncedValueRef.current = serialized;
        onChange(serialized);
        clearActiveTrigger();
      },
      [onChange, clearActiveTrigger, getTriggerEnd]
    );

    // ── Keyboard handler ──────────────────────────────────────────────────────

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        // When emoji autocomplete is active, forward nav keys to emoji ref
        if (activeTrigger?.type === 'emoji' && emojiRef.current) {
          if (e.key === 'Escape') {
            clearActiveTrigger();
            e.preventDefault();
            return;
          }
          if (
            e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight' ||
            e.key === 'Enter' ||
            e.key === 'Tab'
          ) {
            if (emojiRef.current.onKeyDown({ event: e.nativeEvent })) {
              e.preventDefault();
              return;
            }
          }
        }

        // When mention/link autocomplete is active, Escape closes it.
        // (Enter/arrows are handled by those components' document listeners in capture phase
        //  which stopPropagation before this handler fires.)
        if (
          (activeTrigger?.type === 'mention' || activeTrigger?.type === 'link') &&
          e.key === 'Escape'
        ) {
          clearActiveTrigger();
          e.preventDefault();
          return;
        }

        // Escape with no autocomplete active: delegate to parent (e.g. cancel edit)
        if (e.key === 'Escape' && !activeTrigger) {
          e.preventDefault();
          onEscape?.();
          return;
        }

        // Enter inserts newline
        if (e.key === 'Enter' && !e.defaultPrevented) {
          e.preventDefault();
          document.execCommand('insertText', false, '\n');
          // execCommand fires the input event which calls handleInput
        }
      },
      [activeTrigger, clearActiveTrigger, onEscape]
    );

    // ── Focus / blur ──────────────────────────────────────────────────────────

    const handleFocus = useCallback(() => {
      setIsFocused(true);
    }, []);

    const handleBlur = useCallback(() => {
      setIsFocused(false);
      if (containerRef.current) {
        const serialized = serializeContent(containerRef.current);
        lastSyncedValueRef.current = serialized;
      }
    }, []);

    // ── Paste ─────────────────────────────────────────────────────────────────

    const handlePaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      document.execCommand('insertText', false, text);
    }, []);

    // ── Styling ───────────────────────────────────────────────────────────────

    const isSmall = size === 'small';
    const fontSize = isSmall ? '0.875rem' : '1rem';
    const lineHeight = 1.5;
    const paddingY = isSmall ? '8.5px' : '16.5px';
    const paddingX = '14px';

    const minHeight = `calc(${minRows} * ${lineHeight}em + 2 * ${paddingY})`;
    const maxHeight = maxRows ? `calc(${maxRows} * ${lineHeight}em + 2 * ${paddingY})` : undefined;

    const borderColor = isFocused ? theme.palette.primary.main : theme.palette.divider;
    const borderWidth = isFocused ? 2 : 1;

    const editableStyle: React.CSSProperties = {
      outline: 'none',
      cursor: disabled ? 'default' : 'text',
      opacity: disabled ? 0.5 : 1,
      pointerEvents: disabled ? 'none' : undefined,
      fontSize,
      lineHeight,
      fontFamily: theme.typography.fontFamily,
      wordBreak: 'break-word',
      whiteSpace: 'pre-wrap',
      overflowY: 'auto',
      minHeight,
      maxHeight,
      padding: `${paddingY} ${paddingX}`,
      border: `${borderWidth}px solid ${borderColor}`,
      borderRadius: `${theme.shape.borderRadius}px`,
      transition: 'border-color 0.2s, border-width 0.1s',
      boxSizing: 'border-box',
      width: '100%',
    };

    const containerSx: SxProps<Theme> = {
      position: 'relative',
      width: '100%',
      // Placeholder via CSS
      '&:has([contenteditable="true"]:empty)::after': placeholder
        ? {
            content: `"${placeholder}"`,
            position: 'absolute',
            top: paddingY,
            left: paddingX,
            color: 'text.disabled',
            pointerEvents: 'none',
            fontSize,
            lineHeight,
            fontFamily: theme.typography.fontFamily,
          }
        : {},
      ...(sx as object),
    };

    const emojiOpen = activeTrigger?.type === 'emoji' && emojiItems.length > 0;

    return (
      <Box sx={containerSx}>
        <div
          ref={containerRef}
          contentEditable={disabled ? undefined : true}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-placeholder={placeholder}
          data-placeholder={placeholder}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPaste={handlePaste}
          style={editableStyle}
        />

        {/* Emoji autocomplete */}
        <Popper
          open={emojiOpen}
          anchorEl={containerRef.current}
          placement="bottom-start"
          style={{ zIndex: 1500 }}
          modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
        >
          {/* onMouseDown prevents blur before click registers */}
          <Paper elevation={8} onMouseDown={(e) => e.preventDefault()}>
            <EmojiAutocomplete
              ref={emojiRef}
              items={emojiItems}
              command={handleEmojiSelect}
              onClose={clearActiveTrigger}
            />
          </Paper>
        </Popper>

        {/* Mention autocomplete */}
        {activeTrigger?.type === 'mention' && (
          <MentionAutocomplete
            query={activeTrigger.query}
            onSelect={handleMentionSelect}
            onClose={clearActiveTrigger}
            anchorEl={containerRef.current}
          />
        )}

        {/* Link autocomplete */}
        {activeTrigger?.type === 'link' && (
          <CommentLinkAutocomplete
            query={activeTrigger.query}
            isTask={activeTrigger.isTask}
            onSelectNote={handleNoteSelect}
            onSelectTask={handleTaskSelect}
            onClose={clearActiveTrigger}
            anchorEl={containerRef.current}
          />
        )}
      </Box>
    );
  }
);

CommentTextField.displayName = 'CommentTextField';
