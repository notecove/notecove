/**
 * Resizable Splitter Component
 *
 * A draggable divider that allows resizing panels in a two-panel layout.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';

interface ResizableSplitterProps {
  /** Initial width of the right panel in pixels */
  initialWidth?: number;
  /** Minimum width of the right panel in pixels */
  minWidth?: number;
  /** Maximum width of the right panel in pixels */
  maxWidth?: number;
  /** Callback when width changes */
  onWidthChange?: (width: number) => void;
  /** Left panel content */
  leftPanel: React.ReactNode;
  /** Right panel content */
  rightPanel: React.ReactNode;
}

export const ResizableSplitter: React.FC<ResizableSplitterProps> = ({
  initialWidth = 400,
  minWidth = 200,
  maxWidth = 800,
  onWidthChange,
  leftPanel,
  rightPanel,
}) => {
  const [rightWidth, setRightWidth] = useState(initialWidth);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return;

      const containerRect = containerRef.current.getBoundingClientRect();
      const newWidth = containerRect.right - e.clientX;

      // Clamp width within min/max bounds
      const clampedWidth = Math.max(minWidth, Math.min(maxWidth, newWidth));
      setRightWidth(clampedWidth);
      onWidthChange?.(clampedWidth);
    },
    [isDragging, minWidth, maxWidth, onWidthChange]
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    // Prevent text selection while dragging
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <Box ref={containerRef} sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      {/* Left panel */}
      <Box sx={{ flex: 1, overflow: 'hidden' }}>{leftPanel}</Box>

      {/* Draggable divider */}
      <Box
        onMouseDown={handleMouseDown}
        sx={{
          width: 8,
          cursor: 'col-resize',
          backgroundColor: isDragging ? 'primary.main' : 'divider',
          transition: isDragging ? 'none' : 'background-color 0.2s',
          '&:hover': {
            backgroundColor: 'primary.light',
          },
          flexShrink: 0,
        }}
      />

      {/* Right panel */}
      <Box
        sx={{
          width: rightWidth,
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        {rightPanel}
      </Box>
    </Box>
  );
};
