/**
 * Emoji Picker Component
 *
 * A dialog for browsing and selecting emojis with categories, search, and grid display.
 * Supports both Unicode emojis and custom emoji packs (blob emojis).
 */

import React, { useState, useMemo, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  Box,
  TextField,
  Tab,
  Tabs,
  InputAdornment,
  IconButton,
  useTheme,
  Typography,
} from '@mui/material';
import { Search, Close } from '@mui/icons-material';
import { getEmojiRegistry, type Emoji, EmojiCategory, hasVariants } from '@notecove/shared';
import { EmojiVariantPopover } from './EmojiVariantPopover';

interface EmojiPickerProps {
  /** Whether the picker is open */
  open: boolean;
  /** Callback when picker is closed */
  onClose: () => void;
  /** Callback when an emoji is selected */
  onSelect: (emoji: Emoji) => void;
}

/** Category display names */
const CATEGORY_LABELS: Record<string, string> = {
  [EmojiCategory.Smileys]: '😊 Smileys',
  [EmojiCategory.People]: '👋 People',
  [EmojiCategory.Animals]: '🐶 Animals',
  [EmojiCategory.Food]: '🍕 Food',
  [EmojiCategory.Travel]: '✈️ Travel',
  [EmojiCategory.Activities]: '⚽ Activities',
  [EmojiCategory.Objects]: '💡 Objects',
  [EmojiCategory.Symbols]: '❤️ Symbols',
  [EmojiCategory.Flags]: '🏳️ Flags',
  blob: '🟦 Blob',
  [EmojiCategory.RecentlyUsed]: '🕐 Recent',
};

/** Tab value for "all" emojis */
const ALL_TAB = 'all';

export const EmojiPicker: React.FC<EmojiPickerProps> = ({ open, onClose, onSelect }) => {
  const theme = useTheme();
  const registry = getEmojiRegistry();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_TAB);
  const [variantAnchor, setVariantAnchor] = useState<HTMLElement | null>(null);
  const [variantEmoji, setVariantEmoji] = useState<Emoji | null>(null);

  /**
   * Get all available categories from the registry
   */
  const categories = useMemo(() => {
    const stats = registry.getStats();
    return Object.keys(stats.categories).sort();
  }, [registry]);

  /**
   * Get emojis to display based on search query and selected category
   */
  const displayedEmojis = useMemo(() => {
    let emojis: Emoji[];

    if (searchQuery.trim()) {
      // Search mode - ignore category filter
      // registry.search returns EmojiSearchResult[], extract just the emoji
      const searchResults = registry.search(searchQuery, 100);
      emojis = searchResults.map((result) => result.emoji);
    } else if (selectedCategory === ALL_TAB) {
      // Show all emojis (limited for performance)
      emojis = registry.getAll().slice(0, 200);
    } else {
      // Filter by category - show more emojis for specific categories
      emojis = registry
        .getAll()
        .filter((emoji) => {
          if (selectedCategory === 'blob') {
            return emoji.packId === 'blob-emoji';
          }
          return emoji.category === selectedCategory;
        })
        .slice(0, 1000); // Higher limit for specific categories
    }

    // Filter out skin tone variants - they should only appear via right-click variant picker
    // Skin tone variants have shortcodes ending with _tone1, _tone2, _tone3, _tone4, _tone5
    emojis = emojis.filter((emoji) => !/_tone[1-5]$/.test(emoji.shortcode));

    return emojis;
  }, [registry, searchQuery, selectedCategory]);

  /**
   * Handle emoji click
   */
  const handleEmojiClick = useCallback(
    (emoji: Emoji) => {
      onSelect(emoji);
      onClose();
      setSearchQuery(''); // Reset search for next time
    },
    [onSelect, onClose]
  );

  /**
   * Handle category change
   */
  const handleCategoryChange = useCallback((_event: React.SyntheticEvent, newValue: string) => {
    setSelectedCategory(newValue);
  }, []);

  /**
   * Handle search input change
   */
  const handleSearchChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value);
  }, []);

  /**
   * Handle dialog close
   */
  const handleClose = useCallback(() => {
    onClose();
    setSearchQuery('');
    setSelectedCategory(ALL_TAB);
    setVariantAnchor(null);
    setVariantEmoji(null);
  }, [onClose]);

  /**
   * Handle right-click on emoji (show variants if available)
   */
  const handleEmojiRightClick = useCallback(
    (event: React.MouseEvent<HTMLElement>, emoji: Emoji) => {
      if (hasVariants(emoji)) {
        event.preventDefault();
        setVariantAnchor(event.currentTarget);
        setVariantEmoji(emoji);
      }
    },
    []
  );

  /**
   * Handle variant popover close
   */
  const handleVariantClose = useCallback(() => {
    setVariantAnchor(null);
    setVariantEmoji(null);
  }, []);

  /**
   * Handle variant selection
   */
  const handleVariantSelect = useCallback(
    (variant: Emoji) => {
      onSelect(variant);
      onClose();
      setSearchQuery('');
      setVariantAnchor(null);
      setVariantEmoji(null);
    },
    [onSelect, onClose]
  );

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            height: '600px',
            maxHeight: '80vh',
          },
        },
      }}
      aria-labelledby="emoji-picker-dialog-title"
    >
      <DialogTitle
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pb: 1,
        }}
      >
        <Typography variant="h6" id="emoji-picker-dialog-title">
          Select Emoji
        </Typography>
        <IconButton onClick={handleClose} size="small" aria-label="Close emoji picker">
          <Close />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column' }}>
        {/* Search bar */}
        <Box sx={{ px: 2, py: 1 }}>
          <TextField
            fullWidth
            size="small"
            placeholder="Search emojis..."
            value={searchQuery}
            onChange={handleSearchChange}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>

        {/* Category tabs */}
        <Box
          sx={{
            borderBottom: 1,
            borderColor: 'divider',
            px: 2,
          }}
        >
          <Tabs
            value={selectedCategory}
            onChange={handleCategoryChange}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Emoji categories"
          >
            <Tab label="All" value={ALL_TAB} />
            {categories.map((category) => (
              <Tab key={category} label={CATEGORY_LABELS[category] || category} value={category} />
            ))}
            <Tab label={CATEGORY_LABELS['blob']} value="blob" />
          </Tabs>
        </Box>

        {/* Emoji grid */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            p: 2,
          }}
        >
          {displayedEmojis.length === 0 ? (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '200px',
              }}
            >
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {searchQuery ? 'No emojis found' : 'No emojis in this category'}
              </Typography>
            </Box>
          ) : (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(48px, 1fr))',
                gap: 1,
              }}
            >
              {displayedEmojis.map((emoji, index) => (
                <Box
                  key={`${emoji.shortcode}-${index}`}
                  onClick={() => {
                    handleEmojiClick(emoji);
                  }}
                  onContextMenu={(e) => {
                    handleEmojiRightClick(e, emoji);
                  }}
                  sx={{
                    width: 48,
                    height: 48,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    borderRadius: 1,
                    fontSize: '1.75rem',
                    position: 'relative',
                    transition: 'background-color 0.2s',
                    '&:hover': {
                      backgroundColor: theme.palette.action.hover,
                    },
                  }}
                  title={`:${emoji.shortcode}:${hasVariants(emoji) ? ' (right-click for variants)' : ''}`}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleEmojiClick(emoji);
                    }
                  }}
                >
                  {emoji.unicode ? (
                    <span>{emoji.unicode}</span>
                  ) : emoji.imageUrl ? (
                    <img
                      src={emoji.imageUrl}
                      alt={`:${emoji.shortcode}:`}
                      style={{
                        width: '32px',
                        height: '32px',
                        objectFit: 'contain',
                      }}
                      onError={(e) => {
                        // Fallback to shortcode text if image fails
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        if (target.parentElement) {
                          target.parentElement.textContent = `:${emoji.shortcode}:`;
                          target.parentElement.style.fontSize = '0.625rem';
                        }
                      }}
                    />
                  ) : (
                    <Typography variant="caption">:{emoji.shortcode}:</Typography>
                  )}
                  {/* Visual indicator for emojis with variants */}
                  {hasVariants(emoji) && (
                    <Box
                      sx={{
                        position: 'absolute',
                        bottom: 4,
                        right: 4,
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        backgroundColor: theme.palette.primary.main,
                        boxShadow: `0 0 0 2px ${theme.palette.background.paper}`,
                      }}
                      aria-label="Has variants"
                    />
                  )}
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </DialogContent>

      {/* Variant picker popover */}
      <EmojiVariantPopover
        anchorEl={variantAnchor}
        onClose={handleVariantClose}
        emoji={variantEmoji}
        onSelectVariant={handleVariantSelect}
      />
    </Dialog>
  );
};
