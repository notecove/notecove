/**
 * EmojiTextField Component
 *
 * A contenteditable-based input that supports inline emoji rendering:
 * - Unicode emojis are stored and displayed as actual Unicode characters
 * - Custom (blob) emojis are displayed as inline <img> elements and serialized as :shortcode:
 *
 * External API:
 * - value: serialized string (unicode chars + :shortcode: for custom emojis)
 * - onChange: called with serialized string on every change
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import { Box, Popper, Paper, ClickAwayListener, FormLabel } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { getEmojiRegistry } from '@notecove/shared';
import { EmojiAutocomplete, type EmojiItem } from '../EditorPanel/extensions/EmojiAutocomplete';
import {
  COMPLETED_SHORTCODE_RE,
  EMOJI_TRIGGER_RE,
  createCustomEmojiSpan,
  serializeContent,
  renderValueToDom,
  getCursorContext,
  replaceTextRangeWithContent,
} from './emoji-content-editable-utils';

interface EmojiTextFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  placeholder?: string;
  label?: string;
  fullWidth?: boolean;
  variant?: 'standard' | 'outlined';
  required?: boolean;
  error?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  inputProps?: { 'aria-label'?: string; [key: string]: string | undefined };
  sx?: SxProps<Theme>;
  className?: string;
}

export function EmojiTextField({
  value,
  onChange,
  onBlur,
  onKeyDown,
  placeholder,
  label,
  fullWidth = false,
  variant = 'outlined',
  required = false,
  error = false,
  disabled = false,
  autoFocus = false,
  inputProps,
  sx,
  className,
}: EmojiTextFieldProps) {
  const theme = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [emojiItems, setEmojiItems] = useState<EmojiItem[]>([]);
  const [isFocused, setIsFocused] = useState(false);

  // Track the trigger node and start offset for emoji replacement
  const triggerNodeRef = useRef<Text | null>(null);
  const triggerStartRef = useRef<number>(-1);

  const isFocusedRef = useRef(false);
  // Track last synced value to avoid redundant DOM updates
  const lastSyncedValueRef = useRef<string>(value);

  const closePopup = useCallback(() => {
    setAnchorEl(null);
    setEmojiItems([]);
    triggerNodeRef.current = null;
    triggerStartRef.current = -1;
  }, []);

  // Sync value prop → DOM content when value differs from last emitted onChange.
  // We intentionally skip the isFocusedRef guard here: lastSyncedValueRef is updated
  // on every onChange emission, so user-typed changes already match and are skipped.
  // This allows external resets (e.g., parent clearing the value) to apply even while focused.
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
            // Custom emoji → replace with img span
            const span = createCustomEmojiSpan(emoji, matchedShortcode);
            replaceTextRangeWithContent(textNode, start, offsetInNode, span, true);
          } else if (emoji.unicode) {
            // Unicode emoji → replace with unicode char + space
            replaceTextRangeWithContent(textNode, start, offsetInNode, `${emoji.unicode} `, false);
          }
          const serialized = serializeContent(container);
          lastSyncedValueRef.current = serialized;
          onChange(serialized);
          closePopup();
          return;
        }
      }

      // Check for open trigger (e.g. ':smi')
      const triggerMatch = EMOJI_TRIGGER_RE.exec(textBeforeCursor);
      const query = triggerMatch?.[1] ?? '';

      if (triggerMatch && query.length > 0) {
        triggerNodeRef.current = textNode;
        triggerStartRef.current = offsetInNode - triggerMatch[0].length;

        const results = getEmojiRegistry().search(query, 20);
        const items: EmojiItem[] = results.map((r) => ({ ...r.emoji, score: r.score }));
        if (items.length > 0) {
          setEmojiItems(items);
          setAnchorEl(container);
        } else {
          closePopup();
        }
      } else {
        closePopup();
      }
    } else {
      closePopup();
    }

    const serialized = serializeContent(container);
    lastSyncedValueRef.current = serialized;
    onChange(serialized);
  }, [onChange, closePopup]);

  const handleSelect = useCallback(
    ({ shortcode }: { shortcode: string }) => {
      const container = containerRef.current;
      if (!container) return;

      const triggerNode = triggerNodeRef.current;
      const triggerStart = triggerStartRef.current;

      if (!triggerNode || triggerStart < 0) {
        closePopup();
        return;
      }

      const registry = getEmojiRegistry();
      const emoji = registry.get(shortcode);

      // Determine where the trigger ends (current cursor position within the trigger text node)
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const triggerEnd =
        range?.startContainer === triggerNode ? range.startOffset : triggerNode.length;

      if (emoji?.unicode) {
        // Insert unicode character directly
        replaceTextRangeWithContent(
          triggerNode,
          triggerStart,
          triggerEnd,
          `${emoji.unicode} `,
          false
        );
      } else if (emoji?.imageUrl) {
        // Insert custom emoji span
        const span = createCustomEmojiSpan(emoji, shortcode);
        replaceTextRangeWithContent(triggerNode, triggerStart, triggerEnd, span, true);
      } else {
        // Fallback: insert as shortcode text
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
      closePopup();
    },
    [onChange, closePopup]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (anchorEl && e.key === 'Escape') {
        e.preventDefault();
        closePopup();
        return;
      }
      // Let the parent handle keys first (e.g. Enter → create task in dialog)
      if (onKeyDown) {
        onKeyDown(e);
      }
      // Prevent Enter from inserting a newline in the single-line field
      // (only if the parent didn't already handle it)
      if (e.key === 'Enter' && !e.defaultPrevented) {
        e.preventDefault();
      }
    },
    [anchorEl, closePopup, onKeyDown]
  );

  const handleFocus = useCallback(() => {
    isFocusedRef.current = true;
    setIsFocused(true);
  }, []);

  const handleBlur = useCallback(() => {
    isFocusedRef.current = false;
    setIsFocused(false);
    // Sync any final changes
    if (containerRef.current) {
      const serialized = serializeContent(containerRef.current);
      lastSyncedValueRef.current = serialized;
    }
    onBlur?.();
  }, [onBlur]);

  // Handle paste: strip HTML, insert plain text
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    document.execCommand('insertText', false, text);
  }, []);

  const open = Boolean(anchorEl) && emojiItems.length > 0;

  // Compute border color based on state
  const borderColor = error
    ? theme.palette.error.main
    : isFocused
      ? theme.palette.primary.main
      : theme.palette.divider;

  const borderWidth = isFocused ? 2 : 1;

  // Styles for the contenteditable div
  const editableStyle: React.CSSProperties = {
    outline: 'none',
    cursor: disabled ? 'default' : 'text',
    opacity: disabled ? 0.5 : 1,
    pointerEvents: disabled ? 'none' : undefined,
    minHeight: '1.2em',
    lineHeight: 1.5,
    wordBreak: 'break-word',
    whiteSpace: 'pre-wrap',
    // Placeholder via CSS (handled by data-placeholder + ::before in parent)
  };

  if (variant === 'standard') {
    Object.assign(editableStyle, {
      paddingTop: '4px',
      paddingBottom: '4px',
      borderBottom: `${borderWidth}px solid ${borderColor}`,
    });
  } else {
    Object.assign(editableStyle, {
      padding: label ? '8px 14px' : '16.5px 14px',
      border: `${borderWidth}px solid ${borderColor}`,
      borderRadius: theme.shape.borderRadius,
    });
  }

  const containerSx: SxProps<Theme> = {
    position: 'relative',
    ...(fullWidth ? { width: '100%' } : {}),
    ...(sx as object),
  };

  return (
    <>
      <Box sx={containerSx} className={className}>
        {label && (
          <FormLabel
            required={required}
            error={error}
            sx={{
              display: 'block',
              fontSize: '0.75rem',
              mb: 0.5,
              color: error ? 'error.main' : isFocused ? 'primary.main' : 'text.secondary',
            }}
          >
            {label}
          </FormLabel>
        )}

        {/* Wrapper for placeholder support via CSS */}
        <Box
          sx={{
            position: 'relative',
            // Show placeholder when the contenteditable is empty
            '&:has([contenteditable="true"]:empty)::after': placeholder
              ? {
                  content: `"${placeholder}"`,
                  position: 'absolute',
                  top: variant === 'standard' ? '4px' : label ? '8px' : '16.5px',
                  left: variant === 'standard' ? 0 : '14px',
                  color: 'text.disabled',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                }
              : {},
          }}
        >
          <div
            ref={containerRef}
            contentEditable={disabled ? undefined : true}
            suppressContentEditableWarning
            role="textbox"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled || undefined}
            aria-label={inputProps?.['aria-label']}
            data-placeholder={placeholder}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onPaste={handlePaste}
            style={editableStyle}
          />
        </Box>
      </Box>

      <Popper
        open={open}
        anchorEl={anchorEl}
        placement="bottom-start"
        style={{ zIndex: 1500 }}
        modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
      >
        <ClickAwayListener onClickAway={closePopup}>
          {/* onMouseDown preventDefault prevents the browser from moving focus away from the
              contenteditable when the user clicks an emoji. Without this, the div blurs, any
              onBlur handler fires (e.g. exiting edit mode), and the EmojiTextField unmounts
              before the click on the emoji button can register. */}
          <Paper elevation={4} onMouseDown={(e) => e.preventDefault()}>
            <EmojiAutocomplete items={emojiItems} command={handleSelect} onClose={closePopup} />
          </Paper>
        </ClickAwayListener>
      </Popper>
    </>
  );
}
