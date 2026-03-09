/**
 * Left Sidebar Component
 *
 * Contains the FolderPanel which includes folder tree, projects,
 * smart folders, and tags in a unified resizable layout.
 */

import React from 'react';
import { Box } from '@mui/material';
import { FolderPanel } from '../FolderPanel/FolderPanel';

export interface LeftSidebarProps {
  onOpenSettings?: () => void;
  activeSdId?: string | undefined;
  onActiveSdChange?: (sdId: string) => void;
  /** Currently selected folder ID (lifted state for window isolation) */
  selectedFolderId: string | null;
  /** Callback when folder selection changes */
  onFolderSelect: (folderId: string | null) => void;
  tagFilters: Record<string, 'include' | 'exclude'>;
  onTagSelect: (tagId: string) => void;
  onClearTagFilters: () => void;
  /** Callback when section layout changes (for persistence) */
  onSectionLayoutChange?: (sizes: number[]) => void;
  /** Initial section sizes */
  initialSectionSizes?: number[];
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  onOpenSettings,
  activeSdId,
  onActiveSdChange,
  selectedFolderId,
  onFolderSelect,
  tagFilters,
  onTagSelect,
  onClearTagFilters,
  onSectionLayoutChange,
  initialSectionSizes,
}) => {
  // Build FolderPanel props conditionally to avoid passing undefined
  const folderPanelProps: {
    onOpenSettings?: () => void;
    activeSdId?: string;
    onActiveSdChange?: (sdId: string) => void;
    selectedFolderId: string | null;
    onFolderSelect: (folderId: string | null) => void;
    tagFilters: Record<string, 'include' | 'exclude'>;
    onTagSelect: (tagId: string) => void;
    onClearTagFilters: () => void;
    onSectionLayoutChange?: (sizes: number[]) => void;
    initialSectionSizes?: number[];
  } = {
    selectedFolderId,
    onFolderSelect,
    tagFilters,
    onTagSelect,
    onClearTagFilters,
  };

  if (onOpenSettings) folderPanelProps.onOpenSettings = onOpenSettings;
  if (activeSdId) folderPanelProps.activeSdId = activeSdId;
  if (onActiveSdChange) folderPanelProps.onActiveSdChange = onActiveSdChange;
  if (onSectionLayoutChange) folderPanelProps.onSectionLayoutChange = onSectionLayoutChange;
  if (initialSectionSizes) folderPanelProps.initialSectionSizes = initialSectionSizes;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ flex: 1, overflow: 'hidden' }}>
        <FolderPanel {...folderPanelProps} />
      </Box>
    </Box>
  );
};
