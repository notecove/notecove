/**
 * Left Sidebar Component
 *
 * Contains the FolderPanel which includes folder tree, projects,
 * smart folders, and tags in a unified resizable layout.
 */

import React, { useState } from 'react';
import { Box } from '@mui/material';
import { FolderPanel } from '../FolderPanel/FolderPanel';
import { ChatChannelList } from '../ChatPanel/ChatChannelList';
import { ChatChannelDeletedList } from '../ChatPanel/ChatChannelDeletedList';
import { useChatChannels } from '../../hooks/useChatChannels';

interface LeftSidebarProps {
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
  /** Callback to edit a smart folder (opens Advanced Search dialog) */
  onEditSmartFolder?: (smartFolderId: string) => void;
  /** Currently selected chat channel ID (gh#131 Phase 4) */
  selectedChannelId?: string | null;
  /** Callback when chat channel selection changes */
  onChannelSelect?: (channelId: string) => void;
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
  onEditSmartFolder,
  selectedChannelId = null,
  onChannelSelect,
}) => {
  const { channels, deletedChannels, deleteChannel, restoreChannel, purgeChannel } =
    useChatChannels(activeSdId);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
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
    onEditSmartFolder?: (smartFolderId: string) => void;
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
  if (onEditSmartFolder) folderPanelProps.onEditSmartFolder = onEditSmartFolder;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ flex: 1, overflow: 'hidden' }}>
        <FolderPanel {...folderPanelProps} />
      </Box>
      {onChannelSelect && (
        <Box sx={{ borderTop: 1, borderColor: 'divider', overflow: 'auto', maxHeight: '40%' }}>
          {showRecentlyDeleted ? (
            <ChatChannelDeletedList
              channels={deletedChannels}
              onRestoreChannel={(channelId) => void restoreChannel(channelId)}
              onPurgeChannel={(channelId) => void purgeChannel(channelId)}
              onBack={() => setShowRecentlyDeleted(false)}
            />
          ) : (
            <ChatChannelList
              channels={channels}
              selectedChannelId={selectedChannelId}
              onChannelSelect={onChannelSelect}
              onDeleteChannel={(channelId) => void deleteChannel(channelId)}
              onShowRecentlyDeleted={() => setShowRecentlyDeleted(true)}
            />
          )}
        </Box>
      )}
    </Box>
  );
};
