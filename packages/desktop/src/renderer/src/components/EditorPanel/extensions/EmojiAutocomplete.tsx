/**
 * Emoji Autocomplete Component
 * Grid-based emoji picker for autocomplete (5 wide × 4 tall = 20 emojis)
 */

import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { useTheme } from '@mui/material/styles';
import type { SuggestionProps } from '@tiptap/suggestion';
import type { Emoji as BaseEmoji } from '@notecove/shared';
import { LiveAnnouncement } from '../../LiveAnnouncement/LiveAnnouncement';

export interface EmojiItem extends BaseEmoji {
  score: number;
}

/**
 * Base props for EmojiAutocomplete — used in both TipTap editor and plain TextField contexts.
 */
interface EmojiAutocompleteBaseProps {
  items: EmojiItem[];
  command: (attrs: { shortcode: string }) => void;
  onBrowseAll?: () => void;
  onClose?: () => void;
}

/**
 * TipTap-specific props — extends SuggestionProps for use inside the editor.
 * The editor context passes additional TipTap-specific fields.
 */
type EmojiAutocompleteTipTapProps = SuggestionProps<EmojiItem> & {
  onBrowseAll?: () => void;
  onClose?: () => void;
};

type EmojiAutocompleteProps = EmojiAutocompleteBaseProps | EmojiAutocompleteTipTapProps;

export interface EmojiAutocompleteRef {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

export function EmojiAutocomplete({
  ref,
  ...props
}: EmojiAutocompleteProps & { ref?: Ref<EmojiAutocompleteRef> }) {
  const theme = useTheme();
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = props.items;

  useEffect(() => {
    setSelectedIndex(0);
  }, [items]);

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) {
      props.command({ shortcode: item.shortcode });
    }
  };

  const upHandler = () => {
    // Move up in grid (5 columns)
    const newIndex = selectedIndex - 5;
    setSelectedIndex(newIndex >= 0 ? newIndex : selectedIndex);
  };

  const downHandler = () => {
    // Move down in grid (5 columns)
    const newIndex = selectedIndex + 5;
    setSelectedIndex(newIndex < items.length ? newIndex : selectedIndex);
  };

  const leftHandler = () => {
    const newIndex = selectedIndex - 1;
    setSelectedIndex(newIndex >= 0 ? newIndex : items.length - 1);
  };

  const rightHandler = () => {
    const newIndex = selectedIndex + 1;
    setSelectedIndex(newIndex < items.length ? newIndex : 0);
  };

  const enterHandler = () => {
    selectItem(selectedIndex);
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === 'ArrowUp') {
        upHandler();
        return true;
      }

      if (event.key === 'ArrowDown') {
        downHandler();
        return true;
      }

      if (event.key === 'ArrowLeft') {
        leftHandler();
        return true;
      }

      if (event.key === 'ArrowRight') {
        rightHandler();
        return true;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        enterHandler();
        return true;
      }

      return false;
    },
  }));

  if (items.length === 0) {
    return (
      <div
        role="status"
        className="emoji-autocomplete"
        style={{
          padding: '8px',
          backgroundColor: theme.palette.background.paper,
          border: `1px solid ${theme.palette.divider}`,
          borderRadius: '4px',
          boxShadow: theme.shadows[3],
        }}
      >
        <div style={{ color: theme.palette.text.secondary, fontSize: '0.875rem' }}>
          No emojis found
        </div>
      </div>
    );
  }

  // Take up to 20 emojis (5 wide × 4 tall)
  const displayItems = items.slice(0, 20);
  const active = displayItems[selectedIndex];
  const announcement = `${String(displayItems.length)} suggestion${displayItems.length === 1 ? '' : 's'}. ${active ? (active.name ?? active.shortcode) : ''} selected.`;

  return (
    <>
      <LiveAnnouncement message={announcement} />
      <div
        role="listbox"
        aria-label="Emoji suggestions"
        className="emoji-autocomplete"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr)',
          gap: '4px',
          padding: '8px',
          backgroundColor: theme.palette.background.paper,
          border: `1px solid ${theme.palette.divider}`,
          borderRadius: '4px',
          boxShadow: theme.shadows[3],
          maxWidth: '240px', // 5 emojis × ~40px each + padding
        }}
      >
        {displayItems.map((item, index) => (
          <button
            key={`${item.shortcode}-${index}`}
            type="button"
            role="option"
            aria-selected={index === selectedIndex}
            aria-label={item.name ?? item.shortcode}
            className={`emoji-autocomplete-item${index === selectedIndex ? ' selected' : ''}`}
            onClick={() => selectItem(index)}
            onMouseEnter={() => setSelectedIndex(index)}
            style={{
              width: '40px',
              height: '40px',
              padding: '4px',
              border: 'none',
              borderRadius: '4px',
              backgroundColor: index === selectedIndex ? theme.palette.action.hover : 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.5rem',
              transition: 'background-color 0.1s',
            }}
            title={`:${item.shortcode}:`}
          >
            {item.unicode ? (
              // Unicode emoji
              <span
                style={{
                  fontSize: '1.5rem',
                  lineHeight: '1',
                }}
              >
                {item.unicode}
              </span>
            ) : item.imageUrl ? (
              // Custom emoji
              <img
                src={item.imageUrl}
                alt={`:${item.shortcode}:`}
                style={{
                  width: '24px',
                  height: '24px',
                  objectFit: 'contain',
                }}
              />
            ) : null}
          </button>
        ))}

        {/* "Browse all emojis" button at the bottom */}
        <div
          style={{
            gridColumn: '1 / -1',
            paddingTop: '4px',
            borderTop: `1px solid ${theme.palette.divider}`,
            marginTop: '4px',
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (props.onBrowseAll) {
                props.onBrowseAll();
              }
              if (props.onClose) {
                props.onClose();
              }
            }}
            style={{
              width: '100%',
              padding: '6px 8px',
              border: 'none',
              borderRadius: '4px',
              backgroundColor: 'transparent',
              color: theme.palette.text.secondary,
              fontSize: '0.75rem',
              cursor: 'pointer',
              textAlign: 'center',
              transition: 'background-color 0.1s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = theme.palette.action.hover;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            Browse all emojis
          </button>
        </div>
      </div>
    </>
  );
}
