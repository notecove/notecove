/**
 * RelationshipGroup Component
 *
 * A container for a group of related tasks with a label and optional add button.
 */

import { Box, Typography, IconButton, Tooltip, Collapse } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useState } from 'react';

interface RelationshipGroupProps {
  /** Label for the group */
  label: string;
  /** Number of items in the group (for badge display) */
  count?: number;
  /** Whether the group can be expanded/collapsed */
  collapsible?: boolean;
  /** Initial expanded state */
  defaultExpanded?: boolean;
  /** Callback when add button is clicked */
  onAdd?: () => void;
  /** Add button tooltip text */
  addTooltip?: string;
  /** Children to render in the group */
  children: React.ReactNode;
  /** Whether to show the group even if empty */
  showEmpty?: boolean;
  /** Empty state message */
  emptyMessage?: string;
}

export function RelationshipGroup({
  label,
  count,
  collapsible = false,
  defaultExpanded = true,
  onAdd,
  addTooltip = 'Add',
  children,
  showEmpty = true,
  emptyMessage = 'None',
}: RelationshipGroupProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const isEmpty = count === 0;

  // Don't render if empty and showEmpty is false
  if (isEmpty && !showEmpty) {
    return null;
  }

  return (
    <Box sx={{ mb: 2 }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          mb: expanded ? 1 : 0,
        }}
      >
        {collapsible && (
          <IconButton
            size="small"
            onClick={() => {
              setExpanded(!expanded);
            }}
            aria-label={expanded ? 'Collapse' : 'Expand'}
            aria-expanded={expanded}
            sx={{ p: 0.25 }}
          >
            {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
          </IconButton>
        )}

        <Typography
          variant="subtitle2"
          color="text.secondary"
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
          }}
        >
          {label}
          {count !== undefined && (
            <Typography
              component="span"
              variant="caption"
              sx={{
                bgcolor: 'action.selected',
                px: 0.75,
                py: 0.125,
                borderRadius: 1,
                fontSize: '0.7rem',
              }}
            >
              {count}
            </Typography>
          )}
        </Typography>

        {onAdd && (
          <Tooltip title={addTooltip}>
            <IconButton size="small" onClick={onAdd} aria-label={addTooltip} sx={{ p: 0.25 }}>
              <AddIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {/* Content */}
      <Collapse in={!collapsible || expanded}>
        <Box sx={{ pl: collapsible ? 3.5 : 0 }}>
          {isEmpty ? (
            <Typography variant="body2" color="text.disabled" sx={{ fontStyle: 'italic' }}>
              {emptyMessage}
            </Typography>
          ) : (
            children
          )}
        </Box>
      </Collapse>
    </Box>
  );
}
