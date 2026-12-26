/**
 * FolderTreeNode Component
 *
 * Renders individual tree nodes for FolderTree component.
 * Extracted from FolderTree.tsx for modularity.
 */

import { type FC, type MouseEvent } from 'react';
import { Box, Typography, ListItemButton, ListItemText, Chip, Tooltip } from '@mui/material';
import { type NodeModel } from '@minoru/react-dnd-treeview';
import { DroppableFolderNode } from './DroppableFolderNode';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderIcon from '@mui/icons-material/Folder';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import StorageIcon from '@mui/icons-material/Storage';
import LockIcon from '@mui/icons-material/Lock';
import DeleteIcon from '@mui/icons-material/Delete';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useClippedTitle } from '../../hooks/useClippedTitle';
import { isChannelsFolder } from './FolderTreeUtils';

// ============================================================================
// Types
// ============================================================================

export interface FolderTreeNodeProps {
  node: NodeModel;
  depth: number;
  isDropTarget: boolean;
  handleRef: React.RefObject<HTMLDivElement | null>;
  onToggle: () => void;
  // State from parent
  selectedFolderId?: string | null | undefined;
  expandedFolderIds: string[];
  treeData: NodeModel[];
  noteCounts: Map<string, number>;
  isMultiSDMode: boolean;
  activeSdId?: string | undefined;
  // Callbacks
  onSelect: (node: NodeModel) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, folderId: string) => void;
  onSdContextMenu: (event: MouseEvent<HTMLElement>, sdId: string, sdName: string) => void;
  onToggleExpand: (nodeId: string | number, isOpen: boolean) => void;
  onNoteDrop: (noteIds: string[], targetFolderId: string, sourceSdId?: string) => void;
  onTaskDrop: (taskIds: string[], targetFolderId: string) => void;
}

// ============================================================================
// Components
// ============================================================================

/**
 * Spacer node for SD reordering drop targets
 */
const SpacerNode: FC<{
  nodeId: string;
  isDropTarget: boolean;
}> = ({ nodeId, isDropTarget }) => {
  return (
    <Box
      data-testid={`folder-tree-node-${nodeId}`}
      sx={{
        height: isDropTarget ? 8 : 4,
        backgroundColor: isDropTarget ? 'primary.main' : 'transparent',
        transition: 'all 0.2s ease',
        mx: 1,
        borderRadius: 1,
      }}
    />
  );
};

/**
 * Main tree node component
 */
export const FolderTreeNode: FC<FolderTreeNodeProps> = ({
  node,
  depth,
  isDropTarget,
  handleRef,
  onToggle,
  selectedFolderId,
  expandedFolderIds,
  treeData,
  noteCounts,
  isMultiSDMode,
  activeSdId,
  onSelect,
  onContextMenu,
  onSdContextMenu,
  onToggleExpand,
  onNoteDrop,
  onTaskDrop,
}) => {
  const nameProps = useClippedTitle<HTMLSpanElement>(String(node.text));
  const nodeId = String(node.id);

  // Handle spacer nodes
  if (nodeId === 'sd-spacer-top' || nodeId === 'sd-spacer-bottom') {
    return <SpacerNode nodeId={nodeId} isDropTarget={isDropTarget} />;
  }

  const isSelected = nodeId === selectedFolderId;
  const isExpanded = expandedFolderIds.includes(nodeId);
  const noExpand = (node.data as { noExpand?: boolean }).noExpand ?? false;
  const nodeData = node.data as {
    isSD?: boolean;
    isActive?: boolean;
    encrypted?: boolean;
    path?: string;
    isSpecial?: boolean;
    sdId?: string;
  };
  const isSDNode = nodeData.isSD ?? false;
  const isActiveSD = nodeData.isActive ?? false;
  const isSpecialNode = nodeData.isSpecial ?? false;
  const isChannelsNode = isChannelsFolder(nodeId);

  // Check if this node has children
  const hasChildren = treeData.some((n) => n.parent === node.id);

  // Determine if this node belongs to the active SD (for test selectors)
  const belongsToActiveSD =
    isMultiSDMode &&
    activeSdId &&
    ((isSDNode && nodeData.sdId === activeSdId) ||
      (!isSDNode && nodeData.sdId === activeSdId) ||
      (nodeId.includes(':') && nodeId.split(':')[1] === activeSdId));

  // Get the SD ID for this node (for task drop validation)
  const nodeSdId = nodeData.sdId ?? activeSdId ?? '';

  const canToggle = (node.droppable ?? isSDNode) && !noExpand && hasChildren;

  const nodeContent = (
    <ListItemButton
      dense
      data-testid={`folder-tree-node-${nodeId}`}
      data-active-sd={belongsToActiveSD ? 'true' : undefined}
      aria-label={node.text}
      aria-current={isSelected ? 'true' : undefined}
      aria-expanded={canToggle ? isExpanded : undefined}
      onKeyDown={(e) => {
        if (!canToggle || e.target !== e.currentTarget) return;
        if (e.key === 'ArrowRight' && !isExpanded) {
          e.preventDefault();
          onToggle();
          onToggleExpand(node.id, true);
        } else if (e.key === 'ArrowLeft' && isExpanded) {
          e.preventDefault();
          onToggle();
          onToggleExpand(node.id, false);
        }
      }}
      sx={{
        pl: depth * 2,
        py: 0,
        minHeight: 0,
        height: 26, // Force compact height
        backgroundColor: isDropTarget
          ? 'primary.light'
          : isSelected
            ? 'action.selected'
            : isSDNode && isActiveSD
              ? 'action.hover'
              : 'transparent',
        borderLeft: 3,
        borderColor: isDropTarget
          ? 'primary.main'
          : isActiveSD && isSDNode
            ? 'primary.main'
            : 'transparent',
        '&:hover': {
          backgroundColor: 'action.hover',
        },
        fontWeight: isSDNode ? 600 : 400,
      }}
      onClick={() => {
        onSelect(node);
      }}
      onContextMenu={(e) => {
        if (isSDNode) {
          // SD nodes get their own context menu with Rename option
          const sdId = nodeData.sdId;
          if (sdId) {
            onSdContextMenu(e, sdId, node.text);
          }
        } else {
          onContextMenu(e, String(node.id));
        }
      }}
    >
      {/* Expand/collapse chevron */}
      {canToggle && (
        <Box
          component="span"
          aria-hidden="true"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
            onToggleExpand(node.id, !isExpanded);
          }}
          sx={{ mr: 0.5, cursor: 'pointer', display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          {isExpanded ? <ExpandMoreIcon /> : <ChevronRightIcon />}
        </Box>
      )}
      {((!node.droppable && !isSDNode) || noExpand || !hasChildren) && (
        <Box sx={{ width: 24, mr: 0.5, flexShrink: 0 }} />
      )}

      {/* Icon */}
      <Box sx={{ mr: 1, display: 'flex', alignItems: 'center' }}>
        {isSDNode ? (
          <StorageIcon fontSize="small" color={isActiveSD ? 'primary' : 'action'} />
        ) : isChannelsNode ? (
          <ForumOutlinedIcon
            fontSize="small"
            color="action"
            data-testid="folder-tree-node-icon-channels"
          />
        ) : node.droppable ? (
          isExpanded ? (
            <FolderOpenIcon fontSize="small" />
          ) : (
            <FolderIcon fontSize="small" />
          )
        ) : (
          <DeleteIcon fontSize="small" color="action" data-testid="folder-tree-node-icon-delete" />
        )}
      </Box>

      {/* Text and active indicator */}
      <ListItemText
        primary={node.text}
        slotProps={{ primary: nameProps }}
        sx={{
          overflow: 'hidden',
          '& .MuiListItemText-primary': {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
        }}
      />

      {/* Note count badge */}
      {(() => {
        const count = noteCounts.get(String(node.id));
        return (
          count !== undefined &&
          count > 0 && (
            <Chip
              label={count}
              size="small"
              sx={{
                ml: 1,
                height: 20,
                backgroundColor: 'action.hover',
                color: 'text.secondary',
                fontSize: '0.75rem',
              }}
            />
          )
        );
      })()}

      {isSDNode && nodeData.encrypted && (
        <Tooltip title="Encrypted storage space">
          <LockIcon
            fontSize="inherit"
            aria-label="Encrypted storage space"
            sx={{ ml: 0.5, color: 'text.secondary' }}
          />
        </Tooltip>
      )}

      {isSDNode && isActiveSD && (
        <Chip
          label="Active"
          size="small"
          color="primary"
          icon={<CheckCircleIcon />}
          sx={{ ml: 1, height: 20 }}
        />
      )}
    </ListItemButton>
  );

  // All nodes need handleRef for @minoru/react-dnd-treeview drag-and-drop to work
  return (
    <div ref={handleRef}>
      <DroppableFolderNode
        folderId={nodeId}
        folderSdId={nodeSdId}
        onDrop={onNoteDrop}
        onTaskDrop={onTaskDrop}
        isSpecial={isSpecialNode || isSDNode}
      >
        {nodeContent}
      </DroppableFolderNode>
    </div>
  );
};

// ============================================================================
// Drag Preview Component
// ============================================================================

interface DragPreviewProps {
  text: string;
}

export const FolderDragPreview: FC<DragPreviewProps> = ({ text }) => {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        padding: '4px 8px',
        backgroundColor: 'primary.light',
        borderRadius: 1,
        opacity: 0.8,
      }}
    >
      <FolderIcon fontSize="small" sx={{ mr: 1 }} />
      <Typography variant="body2">{text}</Typography>
    </Box>
  );
};

// ============================================================================
// Placeholder Component
// ============================================================================

interface PlaceholderProps {
  depth: number;
}

export const DropPlaceholder: FC<PlaceholderProps> = ({ depth }) => {
  return (
    <Box
      sx={{
        height: '2px',
        backgroundColor: 'primary.main',
        marginLeft: `${depth * 24 + 8}px`,
        marginRight: '8px',
        borderRadius: '1px',
      }}
    />
  );
};
