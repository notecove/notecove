/**
 * FolderCheckboxTree Component
 *
 * Multi-select folder picker rendered as a checkbox tree.
 * Displays folders in their natural tree order (matching the folder panel),
 * with depth-based indentation. Replaces the broken native <select multiple>
 * that caused MUI border overlap issues.
 */

import React, { useMemo } from 'react';
import { Box, Checkbox, FormControlLabel } from '@mui/material';
import FolderIcon from '@mui/icons-material/Folder';

export interface FolderData {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
}

interface FolderCheckboxTreeProps {
  folders: FolderData[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

interface TreeNode {
  folder: FolderData;
  children: TreeNode[];
}

function buildTree(folders: FolderData[]): TreeNode[] {
  const nodeMap = new Map<string, TreeNode>();
  for (const folder of folders) {
    nodeMap.set(folder.id, { folder, children: [] });
  }

  const roots: TreeNode[] = [];
  for (const folder of folders) {
    const node = nodeMap.get(folder.id)!;
    if (folder.parentId === null || !nodeMap.has(folder.parentId)) {
      roots.push(node);
    } else {
      nodeMap.get(folder.parentId)!.children.push(node);
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    [...nodes].sort((a, b) => {
      if (a.folder.order !== b.folder.order) return a.folder.order - b.folder.order;
      return a.folder.name.toLowerCase().localeCompare(b.folder.name.toLowerCase());
    });

  const sortTree = (nodes: TreeNode[]): TreeNode[] =>
    sortNodes(nodes).map((n) => ({ ...n, children: sortTree(n.children) }));

  return sortTree(roots);
}

const FolderCheckboxTreeNode: React.FC<{
  node: TreeNode;
  depth: number;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}> = ({ node, depth, selectedIds, onChange }) => {
  const isChecked = selectedIds.includes(node.folder.id);

  const handleChange = () => {
    if (isChecked) {
      onChange(selectedIds.filter((id) => id !== node.folder.id));
    } else {
      onChange([...selectedIds, node.folder.id]);
    }
  };

  return (
    <>
      <Box data-depth={depth} sx={{ pl: depth * 2, display: 'flex', alignItems: 'center' }}>
        <FormControlLabel
          control={<Checkbox checked={isChecked} onChange={handleChange} size="small" />}
          label={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <FolderIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
              {node.folder.name}
            </Box>
          }
          sx={{ m: 0 }}
        />
      </Box>
      {node.children.map((child) => (
        <FolderCheckboxTreeNode
          key={child.folder.id}
          node={child}
          depth={depth + 1}
          selectedIds={selectedIds}
          onChange={onChange}
        />
      ))}
    </>
  );
};

export const FolderCheckboxTree: React.FC<FolderCheckboxTreeProps> = ({
  folders,
  selectedIds,
  onChange,
}) => {
  const tree = useMemo(() => buildTree(folders), [folders]);

  if (folders.length === 0) return null;

  return (
    <Box
      sx={{
        maxHeight: 200,
        overflowY: 'auto',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        py: 0.5,
      }}
    >
      {tree.map((node) => (
        <FolderCheckboxTreeNode
          key={node.folder.id}
          node={node}
          depth={0}
          selectedIds={selectedIds}
          onChange={onChange}
        />
      ))}
    </Box>
  );
};
