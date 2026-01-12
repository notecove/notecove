/**
 * ColorPickerPopover Component
 *
 * A popover with a grid of color options to pick from.
 */

import React, { useState } from 'react';
import { Box, Popover, IconButton, Tooltip } from '@mui/material';

/** Available column colors */
const COLUMN_COLORS = [
  { value: '#EF4444', name: 'Red' },
  { value: '#F97316', name: 'Orange' },
  { value: '#EAB308', name: 'Yellow' },
  { value: '#22C55E', name: 'Green' },
  { value: '#14B8A6', name: 'Teal' },
  { value: '#3B82F6', name: 'Blue' },
  { value: '#8B5CF6', name: 'Purple' },
  { value: '#EC4899', name: 'Pink' },
  { value: '#888888', name: 'Gray' },
];

interface ColorPickerPopoverProps {
  /** Currently selected color */
  color: string | undefined;
  /** Callback when color is selected */
  onChange: (color: string) => void;
}

export function ColorPickerPopover({ color, onChange }: ColorPickerPopoverProps) {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const open = Boolean(anchorEl);

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleSelectColor = (selectedColor: string) => {
    onChange(selectedColor);
    handleClose();
  };

  const currentColor = color || '#888888';

  return (
    <>
      <Tooltip title="Change color">
        <IconButton
          size="small"
          onClick={handleClick}
          sx={{
            p: 0.5,
            '&:hover': {
              backgroundColor: 'action.hover',
            },
          }}
        >
          <Box
            sx={{
              width: 16,
              height: 16,
              borderRadius: '50%',
              bgcolor: currentColor,
              border: '2px solid',
              borderColor: 'divider',
            }}
          />
        </IconButton>
      </Tooltip>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'left',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'left',
        }}
      >
        <Box
          sx={{
            p: 1,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 0.5,
          }}
        >
          {COLUMN_COLORS.map((c) => (
            <Tooltip key={c.value} title={c.name} placement="top">
              <IconButton
                size="small"
                onClick={() => handleSelectColor(c.value)}
                sx={{
                  p: 0.5,
                  border: c.value === currentColor ? '2px solid' : '2px solid transparent',
                  borderColor: c.value === currentColor ? 'primary.main' : 'transparent',
                  borderRadius: 1,
                  '&:hover': {
                    backgroundColor: 'action.hover',
                  },
                }}
              >
                <Box
                  sx={{
                    width: 24,
                    height: 24,
                    borderRadius: '4px',
                    bgcolor: c.value,
                  }}
                />
              </IconButton>
            </Tooltip>
          ))}
        </Box>
      </Popover>
    </>
  );
}

export default ColorPickerPopover;
