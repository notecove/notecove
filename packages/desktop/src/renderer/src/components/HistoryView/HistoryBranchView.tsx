/**
 * HistoryBranchView
 *
 * Swimlane visualization shown when a history session contains parallel branches
 * (multiple devices editing concurrently without syncing each other's changes).
 *
 * Each branch is a labeled horizontal lane spanning its own [startTime, endTime]
 * within the session's overall time range. A merge indicator appears at the right edge.
 */

import React, { useEffect, useState } from 'react';
import { Box, Typography, Tooltip } from '@mui/material';
import MergeTypeIcon from '@mui/icons-material/MergeType';

interface ParallelBranch {
  instanceId: string;
  startTime: number;
  endTime: number;
}

interface HistoryBranchViewProps {
  noteId: string;
  sessionStartTime: number;
  sessionEndTime: number;
  branches: ParallelBranch[];
}

const LANE_HEIGHT = 24;
const LANE_GAP = 6;
const LABEL_WIDTH = 100;
const MERGE_ICON_WIDTH = 28;

/** Palette of distinct colors for branch lanes */
const BRANCH_COLORS = [
  '#1976d2', // blue
  '#e65100', // orange
  '#388e3c', // green
  '#7b1fa2', // purple
  '#c62828', // red
  '#00838f', // teal
];

export const HistoryBranchView: React.FC<HistoryBranchViewProps> = ({
  noteId,
  sessionStartTime,
  sessionEndTime,
  branches,
}) => {
  const [deviceLabels, setDeviceLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    const instanceIds = branches.map((b) => b.instanceId);
    void window.electronAPI.history
      .resolveInstanceIds(noteId, instanceIds)
      .then(setDeviceLabels)
      .catch(() => {
        // Fall back to truncated IDs
        const fallback: Record<string, string> = {};
        for (const id of instanceIds) {
          fallback[id] = id.slice(0, 8);
        }
        setDeviceLabels(fallback);
      });
  }, [noteId, branches]);

  const duration = sessionEndTime - sessionStartTime;
  if (duration <= 0 || branches.length === 0) return null;

  const totalHeight = branches.length * (LANE_HEIGHT + LANE_GAP) - LANE_GAP;

  return (
    <Box data-testid="history-branch-view" sx={{ mb: 2 }}>
      <Typography
        variant="subtitle2"
        gutterBottom
        sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
      >
        <MergeTypeIcon fontSize="small" color="warning" />
        Concurrent edits detected
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block',
          mb: 1,
        }}
      >
        {branches.length} devices edited this note simultaneously
      </Typography>

      <Box
        sx={{
          position: 'relative',
          height: totalHeight,
          ml: `${LABEL_WIDTH}px`,
          mr: `${MERGE_ICON_WIDTH}px`,
        }}
      >
        {branches.map((branch, idx) => {
          const color = BRANCH_COLORS[idx % BRANCH_COLORS.length] ?? '#1976d2';
          const left = ((branch.startTime - sessionStartTime) / duration) * 100;
          const width = Math.max(2, ((branch.endTime - branch.startTime) / duration) * 100);
          const top = idx * (LANE_HEIGHT + LANE_GAP);
          const label = deviceLabels[branch.instanceId] ?? branch.instanceId.slice(0, 8);

          return (
            <React.Fragment key={branch.instanceId}>
              {/* Label */}
              <Tooltip title={branch.instanceId} placement="left">
                <Typography
                  variant="caption"
                  sx={{
                    position: 'absolute',
                    left: -LABEL_WIDTH,
                    top: top + LANE_HEIGHT / 2,
                    transform: 'translateY(-50%)',
                    width: LABEL_WIDTH - 8,
                    textAlign: 'right',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: color,
                    fontWeight: 600,
                    fontSize: '0.65rem',
                  }}
                >
                  {label}
                </Typography>
              </Tooltip>

              {/* Background track */}
              <Box
                sx={{
                  position: 'absolute',
                  top: top + LANE_HEIGHT / 4,
                  left: 0,
                  right: 0,
                  height: LANE_HEIGHT / 2,
                  bgcolor: 'action.hover',
                  borderRadius: 1,
                }}
              />

              {/* Active bar */}
              <Tooltip
                title={`${branch.instanceId}: ${new Date(branch.startTime).toLocaleTimeString()} – ${new Date(branch.endTime).toLocaleTimeString()}`}
                placement="top"
              >
                <Box
                  data-testid="history-branch-lane"
                  sx={{
                    position: 'absolute',
                    top,
                    left: `${left}%`,
                    width: `${width}%`,
                    height: LANE_HEIGHT,
                    bgcolor: color,
                    borderRadius: 1,
                    opacity: 0.85,
                    cursor: 'default',
                    '&:hover': { opacity: 1 },
                  }}
                />
              </Tooltip>
            </React.Fragment>
          );
        })}

        {/* Merge indicator at right edge */}
        <Tooltip title="Branches merged (synced)" placement="right">
          <Box
            sx={{
              position: 'absolute',
              right: -MERGE_ICON_WIDTH,
              top: 0,
              bottom: 0,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <MergeTypeIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          </Box>
        </Tooltip>
      </Box>
    </Box>
  );
};
