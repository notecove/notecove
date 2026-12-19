/**
 * RecentNotificationsList
 *
 * Read-only list of the last ~50 notification matches from the shared NotificationPipeline's
 * in-memory buffer (rule name, matched task, timestamp). Not persisted — empty again after an
 * app restart. Clicking a row opens the matched task.
 *
 * @see plans/notify-on-events (Plan note, Phase 6)
 */

import { useEffect, useState } from 'react';
import { Box, List, ListItem, ListItemButton, Typography } from '@mui/material';
import type { RecentNotificationMatchDto } from '../../../../main/ipc/handlers/notification-match-handlers';

export function RecentNotificationsList() {
  const [matches, setMatches] = useState<RecentNotificationMatchDto[]>([]);

  useEffect(() => {
    let active = true;
    void window.electronAPI.notificationMatch.listRecent().then((data) => {
      if (active) {
        setMatches(data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (matches.length === 0) {
    return (
      <Typography color="text.secondary">
        No recent notifications. Matches fired since the app started will appear here.
      </Typography>
    );
  }

  return (
    <List dense disablePadding>
      {matches.map((match, index) => (
        <ListItem
          key={`${match.ruleId}-${match.taskId}-${match.matchedAt}-${index}`}
          disablePadding
        >
          <ListItemButton
            onClick={() => {
              if (match.task) {
                void window.electronAPI.project.openWindowWithTask(match.projectId, match.taskId);
              }
            }}
            disabled={!match.task}
          >
            <Box sx={{ display: 'flex', flexDirection: 'column' }}>
              <Typography variant="body2">
                {match.ruleName}
                {' — '}
                {match.task ? match.task.title : 'Task no longer exists'}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {new Date(match.matchedAt).toLocaleString()}
              </Typography>
            </Box>
          </ListItemButton>
        </ListItem>
      ))}
    </List>
  );
}
