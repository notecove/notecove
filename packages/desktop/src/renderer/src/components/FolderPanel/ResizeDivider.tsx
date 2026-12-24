/**
 * Draggable divider between sidebar sections.
 * Uses a thin visible line with a larger invisible hit target for easy dragging.
 */

import React, { useCallback, useRef } from 'react';
import { Box, useTheme } from '@mui/material';

interface ResizeDividerProps {
  /** Called with the vertical drag delta in pixels (positive = down) */
  onDrag: (deltaY: number) => void;
}

export const ResizeDivider: React.FC<ResizeDividerProps> = ({ onDrag }) => {
  const theme = useTheme();
  const lastY = useRef(0);
  const dragging = useRef(false);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragging.current) return;
      const delta = e.clientY - lastY.current;
      lastY.current = e.clientY;
      onDrag(delta);
    },
    [onDrag]
  );

  const handleMouseUp = useCallback(() => {
    dragging.current = false;
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, [handleMouseMove]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      lastY.current = e.clientY;
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
    },
    [handleMouseMove, handleMouseUp]
  );

  return (
    <Box
      onMouseDown={handleMouseDown}
      sx={{
        position: 'relative',
        height: '5px',
        cursor: 'row-resize',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        '&::before': {
          content: '""',
          position: 'absolute',
          left: 0,
          right: 0,
          height: '1px',
          top: '50%',
          transform: 'translateY(-50%)',
          backgroundColor: 'divider',
          transition: 'height 0.1s, background-color 0.2s',
        },
        '&:hover::before': {
          height: '3px',
          backgroundColor: theme.palette.primary.main,
        },
      }}
    />
  );
};
