/**
 * EmojiText Component
 *
 * Renders text with emoji shortcodes replaced by actual emojis.
 * - Unicode emojis render as styled <span> elements
 * - Custom emojis render as inline <img> elements
 * - Unknown shortcodes are left as plain text
 *
 * Used in note list titles, breadcrumbs, and other non-editor contexts.
 */

import React, { useMemo } from 'react';
import { getEmojiRegistry, handleEmojiImageError } from '@notecove/shared';

const EMOJI_SHORTCODE_PATTERN = /:([^\s:]+):/g;

const EMOJI_FONT_FAMILY =
  'Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, Android Emoji, EmojiSymbols';

interface EmojiTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Parse text and return React elements with emojis rendered inline.
 */
function parseEmojiText(text: string): React.ReactNode[] {
  if (!text) return [];

  const registry = getEmojiRegistry();
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const regex = new RegExp(EMOJI_SHORTCODE_PATTERN.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const shortcode = match[1];
    if (!shortcode) continue;

    const emoji = registry.get(shortcode);
    if (!emoji) {
      // Unknown shortcode — leave as plain text, continue scanning
      continue;
    }

    // Add text before the match
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    if (emoji.unicode) {
      // Unicode emoji — render as styled span
      parts.push(
        <span
          key={`emoji-${match.index}`}
          className="emoji-text-unicode"
          style={{ fontFamily: EMOJI_FONT_FAMILY }}
          aria-label={emoji.name || shortcode}
          role="img"
        >
          {emoji.unicode}
        </span>
      );
    } else if (emoji.imageUrl) {
      // Custom emoji — render as inline img
      parts.push(
        <img
          key={`emoji-${match.index}`}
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

    lastIndex = match.index + match[0].length;
  }

  // Add remaining text after last match
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  // If no emojis were found, return the original text as-is
  if (parts.length === 0) {
    return [text];
  }

  return parts;
}

export const EmojiText: React.FC<EmojiTextProps> = React.memo(({ text, className, style }) => {
  const content = useMemo(() => parseEmojiText(text), [text]);

  return (
    <span className={className} style={style}>
      {content}
    </span>
  );
});

EmojiText.displayName = 'EmojiText';
