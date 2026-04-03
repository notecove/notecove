/**
 * CommentContent component
 *
 * Renders comment text with rich inline content:
 * - @mentions — highlighted span
 * - URLs (https?://...) — clickable link, opens externally
 * - Emoji shortcodes (:smile:) — rendered via emoji registry
 * - Note links ([[id|title]]) — inline chip showing the title
 * - Task links ([[T:id|title]]) — inline chip showing the title
 */

import React from 'react';
import { Typography, Box } from '@mui/material';
import { getEmojiRegistry, handleEmojiImageError } from '@notecove/shared';

// ── Token patterns ────────────────────────────────────────────────────────────
//
// Order matters in the alternation: task links must come before note links so
// the [[T:...]] prefix is captured by the task-link branch first.
//
// Groups:
//  1 – task link   [[T:id|title]]
//  2 – note link   [[id|title]]  (id may include #heading)
//  3 – URL         https?://...
//  4 – emoji       :shortcode:
//  5 – mention     @\w+

const TOKEN_PATTERN =
  /(\[\[[Tt]:[^\]|]+\|[^\]]*\]\])|(\[\[(?![Tt]:)[^\]|]+(?:#[^\]|]+)?\|[^\]]*\]\])|(https?:\/\/[^\s<>"')\]]+)|(:[^\s:]+:)|(@\w+)/g;

const EMOJI_FONT_FAMILY =
  'Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, Android Emoji, EmojiSymbols';

interface CommentContentProps {
  /** The comment content text */
  content: string;
  /** Optional variant for typography */
  variant?: 'body1' | 'body2' | 'caption';
}

/**
 * Strip trailing punctuation from a URL that was captured greedily.
 * Handles URLs ending in . , ) ; ! ? etc. that aren't part of the URL itself.
 */
function trimUrlTrailing(url: string): string {
  return url.replace(/[.,;:!?)]+$/, '');
}

/**
 * Extract the title from a [[...]] link syntax.
 * Returns the substring after the last `|` and before `]]`.
 */
function extractLinkTitle(raw: string): string {
  const pipeIdx = raw.lastIndexOf('|');
  if (pipeIdx === -1) return raw;
  return raw.slice(pipeIdx + 1, raw.length - 2); // strip trailing ]]
}

/**
 * Tokenise comment text into React nodes covering all rich content types.
 */
function parseCommentContent(content: string): React.ReactNode[] {
  if (!content) return [];

  const registry = getEmojiRegistry();
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyCounter = 0;
  const regex = new RegExp(TOKEN_PATTERN.source, TOKEN_PATTERN.flags);
  let match: RegExpExecArray | null;

  while ((match = regex.exec(content)) !== null) {
    const [fullMatch, taskLink, noteLink, rawUrl, emojiCode, mention] = match;

    // Plain text before this token
    if (match.index > lastIndex) {
      parts.push(content.slice(lastIndex, match.index));
    }

    const key = `token-${keyCounter++}`;

    if (taskLink) {
      // ── Task link chip ──────────────────────────────────────────────────────
      const title = extractLinkTitle(fullMatch);
      parts.push(
        <Box
          key={key}
          component="span"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            px: 0.75,
            py: 0.125,
            border: 1,
            borderColor: 'divider',
            borderRadius: 0.75,
            fontSize: '0.85em',
            fontWeight: 500,
            bgcolor: 'action.hover',
            mx: 0.25,
            cursor: 'default',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </Box>
      );
    } else if (noteLink) {
      // ── Note link chip ──────────────────────────────────────────────────────
      const title = extractLinkTitle(fullMatch);
      parts.push(
        <Box
          key={key}
          component="span"
          sx={{
            display: 'inline',
            color: 'secondary.main',
            fontWeight: 500,
            borderBottom: '1px dotted',
            borderColor: 'secondary.main',
            mx: 0.125,
            cursor: 'default',
          }}
        >
          {title}
        </Box>
      );
    } else if (rawUrl) {
      // ── URL link ────────────────────────────────────────────────────────────
      const url = trimUrlTrailing(rawUrl);
      // If we trimmed, push the trimmed part back as plain text
      if (url.length < rawUrl.length) {
        parts.push(
          <a
            key={key}
            href={url}
            onClick={(e) => {
              e.preventDefault();
              void window.electronAPI.shell.openExternal(url);
            }}
            style={{ color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
          >
            {url}
          </a>
        );
        parts.push(rawUrl.slice(url.length));
      } else {
        parts.push(
          <a
            key={key}
            href={url}
            onClick={(e) => {
              e.preventDefault();
              void window.electronAPI.shell.openExternal(url);
            }}
            style={{ color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
          >
            {url}
          </a>
        );
      }
    } else if (emojiCode) {
      // ── Emoji shortcode ─────────────────────────────────────────────────────
      const shortcode = emojiCode.slice(1, -1); // strip surrounding colons
      const emoji = registry.get(shortcode);

      if (!emoji) {
        // Unknown shortcode — leave as plain text
        parts.push(fullMatch);
      } else if (emoji.unicode) {
        parts.push(
          <span
            key={key}
            className="emoji-text-unicode"
            style={{ fontFamily: EMOJI_FONT_FAMILY }}
            aria-label={emoji.name || shortcode}
            role="img"
          >
            {emoji.unicode}
          </span>
        );
      } else if (emoji.imageUrl) {
        parts.push(
          <img
            key={key}
            src={emoji.imageUrl}
            alt={`:${shortcode}:`}
            aria-label={emoji.name || shortcode}
            className={`emoji-text-custom${emoji.animated ? ' emoji-text-animated' : ''}`}
            style={{
              height: '1.2em',
              width: '1.2em',
              verticalAlign: 'middle',
              objectFit: 'contain',
              display: 'inline',
              margin: '0 0.05em',
            }}
            loading="lazy"
            onError={(e) => {
              handleEmojiImageError(shortcode, e.currentTarget);
            }}
          />
        );
      }
    } else if (mention) {
      // ── @mention ────────────────────────────────────────────────────────────
      parts.push(
        <Box
          key={key}
          component="span"
          sx={{
            color: 'primary.main',
            fontWeight: 500,
            bgcolor: 'primary.light',
            borderRadius: 0.5,
            px: 0.5,
            py: 0.125,
            '.MuiBox-root[data-theme="dark"] &': {
              bgcolor: 'primary.dark',
              color: 'primary.contrastText',
            },
          }}
        >
          {fullMatch}
        </Box>
      );
    }

    lastIndex = match.index + fullMatch.length;
  }

  // Remaining plain text after last token
  if (lastIndex < content.length) {
    parts.push(content.slice(lastIndex));
  }

  return parts.length === 0 ? [content] : parts;
}

/**
 * CommentContent — Renders comment text with rich inline content
 */
export const CommentContent: React.FC<CommentContentProps> = ({ content, variant = 'body2' }) => {
  const parts = parseCommentContent(content);

  if (parts.length === 1 && typeof parts[0] === 'string') {
    return (
      <Typography variant={variant} sx={{ whiteSpace: 'pre-wrap' }}>
        {parts[0]}
      </Typography>
    );
  }

  return (
    <Typography variant={variant} component="div" sx={{ whiteSpace: 'pre-wrap' }}>
      {parts}
    </Typography>
  );
};
