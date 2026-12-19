/**
 * NotificationRuleSettings
 *
 * Settings tab: pick a project, list its notification rules, toggle/edit/delete them,
 * and create new ones. Rules fire local OS notifications for CLI/sync-originated task
 * transitions matching their from/to filters.
 *
 * @see plans/notify-on-events (Plan note, Phase 6)
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Switch,
  IconButton,
  Tooltip,
  Typography,
  type SelectChangeEvent,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import type { StateConfig, TypeConfig } from '@notecove/shared';
import { useNotificationRules } from '../../hooks/useNotificationRules';
import { NotificationRuleDialog, type NotificationRuleSaveInput } from './NotificationRuleDialog';
import { RecentNotificationsList } from './RecentNotificationsList';
import type { NotificationRule } from '../../../../main/database/notification-rule-repository';

interface ProjectOption {
  id: string;
  name: string;
}

export function NotificationRuleSettings() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [states, setStates] = useState<StateConfig[]>([]);
  const [types, setTypes] = useState<TypeConfig[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<NotificationRule | undefined>(undefined);

  const { rules, refetch } = useNotificationRules(projectId);

  useEffect(() => {
    let active = true;
    void window.electronAPI.project.list().then((data) => {
      if (active) {
        setProjects(data);
        const firstProject = data[0];
        if (firstProject) {
          setProjectId((prev) => prev ?? firstProject.id);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!projectId) {
      setStates([]);
      setTypes([]);
      return;
    }
    let active = true;
    void Promise.all([
      window.electronAPI.project.getStates(projectId),
      window.electronAPI.project.getTypes(projectId),
    ]).then(([s, t]) => {
      if (active) {
        setStates(s);
        setTypes(t);
      }
    });
    return () => {
      active = false;
    };
  }, [projectId]);

  const handleProjectChange = useCallback((e: SelectChangeEvent) => {
    setProjectId(e.target.value);
  }, []);

  const handleAddRule = useCallback(() => {
    setEditingRule(undefined);
    setDialogOpen(true);
  }, []);

  const handleEditRule = useCallback((rule: NotificationRule) => {
    setEditingRule(rule);
    setDialogOpen(true);
  }, []);

  const handleToggleEnabled = useCallback(
    (rule: NotificationRule) => {
      if (!projectId) return;
      void window.electronAPI.notificationRule.setEnabled(rule.id, projectId, !rule.enabled);
    },
    [projectId]
  );

  const handleSave = useCallback(
    async (input: NotificationRuleSaveInput) => {
      if (input.id) {
        await window.electronAPI.notificationRule.update(input.id, input.projectId, {
          name: input.name,
          fromFilterJson: input.fromFilterJson,
          toFilterJson: input.toFilterJson,
          notifyOnCatchup: input.notifyOnCatchup,
        });
      } else {
        await window.electronAPI.notificationRule.create({
          projectId: input.projectId,
          name: input.name,
          fromFilterJson: input.fromFilterJson,
          toFilterJson: input.toFilterJson,
          notifyOnCatchup: input.notifyOnCatchup,
          enabled: input.enabled,
        });
      }
      await refetch();
    },
    [refetch]
  );

  const handleDelete = useCallback(
    async (ruleId: string) => {
      if (!projectId) return;
      await window.electronAPI.notificationRule.remove(ruleId, projectId);
      await refetch();
    },
    [projectId, refetch]
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <FormControl sx={{ minWidth: 240 }} size="small">
          <InputLabel id="notification-rule-project-label">Project</InputLabel>
          <Select
            labelId="notification-rule-project-label"
            label="Project"
            value={projectId ?? ''}
            onChange={handleProjectChange}
          >
            {projects.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Button variant="contained" onClick={handleAddRule} disabled={!projectId}>
          Add Rule
        </Button>
      </Box>

      {rules.length === 0 ? (
        <Typography color="text.secondary">
          No notification rules configured for this project.
        </Typography>
      ) : (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Enabled</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rules.map((rule) => (
              <TableRow key={rule.id}>
                <TableCell>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    {rule.name}
                    {rule.broken && (
                      <Tooltip title="This rule references a deleted state or type and will no longer match.">
                        <Chip label="Broken" color="warning" size="small" variant="outlined" />
                      </Tooltip>
                    )}
                  </Box>
                </TableCell>
                <TableCell>
                  <Switch
                    checked={rule.enabled}
                    onChange={() => handleToggleEnabled(rule)}
                    slotProps={{ input: { 'aria-label': `Enabled: ${rule.name}` } }}
                  />
                </TableCell>
                <TableCell align="right">
                  <IconButton
                    aria-label={`Edit rule ${rule.name}`}
                    onClick={() => handleEditRule(rule)}
                    size="small"
                  >
                    <EditIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {projectId && (
        <NotificationRuleDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          actions={{ onSave: handleSave, onDelete: handleDelete }}
          {...(editingRule && { rule: editingRule })}
          projectId={projectId}
          states={states}
          types={types}
        />
      )}

      <Typography variant="subtitle2" sx={{ mt: 2 }}>
        Recent Notifications
      </Typography>
      <RecentNotificationsList />
    </Box>
  );
}
