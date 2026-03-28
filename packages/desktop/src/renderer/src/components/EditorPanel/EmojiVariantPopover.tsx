/**
 * Emoji Variant Popover
 *
 * Shows skin tone variants when right-clicking on an emoji that supports them.
 */

import React from 'react';
import { Popover, Box, useTheme, Typography } from '@mui/material';
import type { Emoji } from '@notecove/shared';

interface EmojiVariantPopoverProps {
  /** The anchor element (emoji cell that was right-clicked) */
  anchorEl: HTMLElement | null;
  /** Callback to close the popover */
  onClose: () => void;
  /** The base emoji whose variants to show */
  emoji: Emoji | null;
  /** Callback when a variant is selected */
  onSelectVariant: (variant: Emoji) => void;
}

export const EmojiVariantPopover: React.FC<EmojiVariantPopoverProps> = ({
  anchorEl,
  onClose,
  emoji,
  onSelectVariant,
}) => {
  const theme = useTheme();
  const open = Boolean(anchorEl) && Boolean(emoji) && Boolean(emoji?.variants?.length);

  const handleVariantClick = (variant: Emoji) => {
    onSelectVariant(variant);
    onClose();
  };

  if (!emoji || !emoji.variants || emoji.variants.length === 0) {
    return null;
  }

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'center',
      }}
      transformOrigin={{
        vertical: 'top',
        horizontal: 'center',
      }}
      slotProps={{
        paper: {
          sx: {
            p: 1,
            boxShadow: theme.shadows[8],
          },
        },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'row',
          gap: 0.5,
          alignItems: 'center',
        }}
      >
        {/* Base emoji (no variant) */}
        <Box
          onClick={() => handleVariantClick(emoji)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleVariantClick(emoji);
            }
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
            transition: 'background-color 0.2s',
            '&:hover': {
              backgroundColor: theme.palette.action.hover,
            },
          }}
          title={`:${emoji.shortcode}:`}
          role="button"
          tabIndex={0}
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
            />
          ) : (
            <Typography variant="caption">:{emoji.shortcode}:</Typography>
          )}
        </Box>

        {/* Skin tone variants */}
        {emoji.variants.map((variant, index) => (
          <Box
            key={`${variant.shortcode}-${index}`}
            onClick={() => handleVariantClick(variant)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleVariantClick(variant);
              }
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
              transition: 'background-color 0.2s',
              '&:hover': {
                backgroundColor: theme.palette.action.hover,
              },
            }}
            title={`:${variant.shortcode}:`}
            role="button"
            tabIndex={0}
          >
            {variant.unicode ? (
              <span>{variant.unicode}</span>
            ) : variant.imageUrl ? (
              <img
                src={variant.imageUrl}
                alt={`:${variant.shortcode}:`}
                style={{
                  width: '32px',
                  height: '32px',
                  objectFit: 'contain',
                }}
              />
            ) : (
              <Typography variant="caption">:{variant.shortcode}:</Typography>
            )}
          </Box>
        ))}
      </Box>
    </Popover>
  );
};
