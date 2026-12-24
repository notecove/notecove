/**
 * Keyboard Shortcuts Settings Panel
 *
 * Displays a categorized reference of all keyboard shortcuts available in NoteCove.
 */

import React from 'react';
import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';

interface Shortcut {
  action: string;
  mac: string;
  win: string;
}

interface ShortcutCategory {
  category: string;
  shortcuts: Shortcut[];
}

const isMac = typeof navigator !== 'undefined' && navigator.platform.startsWith('Mac');

/**
 * Format a shortcut string for display.
 * Uses ⌘ / ⌥ / ⇧ symbols on macOS and text like Ctrl / Alt / Shift on Windows/Linux.
 */
function formatShortcut(shortcut: string): string {
  if (isMac) {
    return shortcut
      .replace(/Cmd/g, '⌘')
      .replace(/Alt/g, '⌥')
      .replace(/Shift/g, '⇧')
      .replace(/Ctrl/g, '⌃')
      .replace(/\+/g, '');
  }
  return shortcut;
}

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    category: 'Formatting',
    shortcuts: [
      { action: 'Bold', mac: 'Cmd+B', win: 'Ctrl+B' },
      { action: 'Italic', mac: 'Cmd+I', win: 'Ctrl+I' },
      { action: 'Underline', mac: 'Cmd+U', win: 'Ctrl+U' },
      { action: 'Strikethrough', mac: 'Cmd+Shift+S', win: 'Ctrl+Shift+S' },
      { action: 'Inline Code', mac: 'Cmd+E', win: 'Ctrl+E' },
      { action: 'Insert Link', mac: 'Cmd+K', win: 'Ctrl+K' },
      { action: 'Heading 1', mac: 'Cmd+Alt+1', win: 'Ctrl+Alt+1' },
      { action: 'Heading 2', mac: 'Cmd+Alt+2', win: 'Ctrl+Alt+2' },
      { action: 'Heading 3', mac: 'Cmd+Alt+3', win: 'Ctrl+Alt+3' },
      { action: 'Bullet List', mac: 'Cmd+Shift+8', win: 'Ctrl+Shift+8' },
      { action: 'Ordered List', mac: 'Cmd+Shift+7', win: 'Ctrl+Shift+7' },
      { action: 'Blockquote', mac: 'Cmd+Shift+Q', win: 'Ctrl+Shift+Q' },
    ],
  },
  {
    category: 'Editing',
    shortcuts: [
      { action: 'Undo', mac: 'Cmd+Z', win: 'Ctrl+Z' },
      { action: 'Redo', mac: 'Cmd+Shift+Z', win: 'Ctrl+Shift+Z' },
      { action: 'Cut', mac: 'Cmd+X', win: 'Ctrl+X' },
      { action: 'Copy', mac: 'Cmd+C', win: 'Ctrl+C' },
      { action: 'Paste', mac: 'Cmd+V', win: 'Ctrl+V' },
      { action: 'Select All', mac: 'Cmd+A', win: 'Ctrl+A' },
    ],
  },
  {
    category: 'Search',
    shortcuts: [
      { action: 'Quick Open', mac: 'Cmd+O', win: 'Ctrl+O' },
      { action: 'Switch Window', mac: 'Cmd+Shift+K', win: 'Ctrl+Shift+K' },
      { action: 'Find in Note', mac: 'Cmd+F', win: 'Ctrl+F' },
      { action: 'Find Notes', mac: 'Cmd+Shift+F', win: 'Ctrl+Shift+F' },
      { action: 'Find Folder', mac: 'Cmd+Alt+Shift+F', win: 'Ctrl+Alt+Shift+F' },
      { action: 'Advanced Search', mac: 'Cmd+Alt+F', win: 'Ctrl+Alt+F' },
    ],
  },
  {
    category: 'Navigation',
    shortcuts: [
      { action: 'New Note', mac: 'Cmd+N', win: 'Ctrl+N' },
      { action: 'Settings', mac: 'Cmd+,', win: 'Ctrl+,' },
      { action: 'Toggle Left Sidebar', mac: 'Cmd+Shift+1', win: 'Ctrl+Shift+1' },
      { action: 'Toggle Notes List', mac: 'Cmd+Shift+0', win: 'Ctrl+Shift+0' },
      { action: 'Toggle Dark Mode', mac: 'Cmd+Shift+D', win: 'Ctrl+Shift+D' },
      { action: 'Toggle Outline Panel', mac: 'Cmd+Shift+O', win: 'Ctrl+Shift+O' },
      { action: 'Present Mode', mac: 'Cmd+Shift+P', win: 'Ctrl+Shift+P' },
      { action: 'Print', mac: 'Cmd+P', win: 'Ctrl+P' },
      { action: 'Export to Markdown', mac: 'Cmd+Shift+E', win: 'Ctrl+Shift+E' },
      { action: 'Import Markdown', mac: 'Cmd+Shift+I', win: 'Ctrl+Shift+M' },
    ],
  },
  {
    category: 'Tools',
    shortcuts: [
      { action: 'View History', mac: 'Cmd+Alt+H', win: 'Ctrl+Alt+H' },
      { action: 'View Backlinks', mac: 'Cmd+Shift+B', win: 'Ctrl+Shift+B' },
      { action: 'Close Window', mac: 'Cmd+W', win: 'Ctrl+W' },
      { action: 'New Window', mac: 'Cmd+Shift+W', win: 'Ctrl+Shift+W' },
    ],
  },
];

export const KeyboardShortcutsSettings: React.FC = () => {
  return (
    <Box>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 2,
        }}
      >
        Keyboard shortcuts available in NoteCove.
      </Typography>
      {SHORTCUT_CATEGORIES.map(({ category, shortcuts }) => (
        <Box key={category} sx={{ mb: 3 }}>
          <Typography
            variant="subtitle2"
            sx={{ mb: 1, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}
          >
            {category}
          </Typography>
          <Table size="small" aria-label={`${category} keyboard shortcuts`}>
            <TableHead>
              <TableRow>
                <TableCell>Action</TableCell>
                <TableCell>{isMac ? 'Shortcut' : 'Windows / Linux'}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shortcuts.map(({ action, mac, win }) => (
                <TableRow key={action}>
                  <TableCell>{action}</TableCell>
                  <TableCell>
                    <Typography
                      component="kbd"
                      variant="body2"
                      sx={{
                        fontFamily: 'monospace',
                        fontSize: '0.8rem',
                        px: 0.75,
                        py: 0.25,
                        borderRadius: 0.5,
                        border: '1px solid',
                        borderColor: 'divider',
                        backgroundColor: 'action.hover',
                      }}
                    >
                      {formatShortcut(isMac ? mac : win)}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      ))}
    </Box>
  );
};
