/**
 * NotificationRuleDialog Component
 *
 * Dialog for creating and editing a notification rule: a from/to state-transition
 * filter pair that, when matched by a CLI- or sync-originated task change, fires a
 * local OS notification.
 *
 * @see plans/notify-on-events (Plan note, Phase 6)
 */

import { useState, useCallback, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Checkbox,
  FormControlLabel,
  Typography,
  Divider,
} from '@mui/material';
import type { StateConfig, TypeConfig } from '@notecove/shared';
import { useAllTagNames } from '../../hooks/useAllTagNames';
import { FilterBuilder } from '../BoardSettings/FilterBuilder';
import type { NotificationRule } from '../../../../main/database/notification-rule-repository';

/** The shape saved by the dialog: an id is present only when editing. */
export interface NotificationRuleSaveInput {
  id?: string;
  projectId: string;
  name: string;
  fromFilterJson: string | null;
  toFilterJson: string | null;
  notifyOnCatchup: boolean;
  enabled: boolean;
}

/** Rule mutations the dialog can trigger. Grouped since they're always passed together. */
export interface NotificationRuleActions {
  onSave: (input: NotificationRuleSaveInput) => void | Promise<void>;
  onDelete?: (ruleId: string) => void | Promise<void>;
}

interface NotificationRuleDialogProps {
  open: boolean;
  onClose: () => void;
  actions: NotificationRuleActions;
  /** Existing rule to edit (omitted for a new rule) */
  rule?: NotificationRule;
  projectId: string;
  states: StateConfig[];
  types: TypeConfig[];
}

export function NotificationRuleDialog({
  open,
  onClose,
  actions,
  rule,
  projectId,
  states,
  types,
}: NotificationRuleDialogProps) {
  const { onSave, onDelete } = actions;
  const isEditing = !!rule;
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [name, setName] = useState(rule?.name ?? 'New Rule');
  const [fromFilterJson, setFromFilterJson] = useState<string | undefined>(
    rule?.fromFilterJson ?? undefined
  );
  const [toFilterJson, setToFilterJson] = useState<string | undefined>(
    rule?.toFilterJson ?? undefined
  );
  const [notifyOnCatchup, setNotifyOnCatchup] = useState(rule?.notifyOnCatchup ?? false);
  const tags = useAllTagNames(open);

  useEffect(() => {
    setConfirmingDelete(false);
    if (open && rule) {
      setName(rule.name);
      setFromFilterJson(rule.fromFilterJson ?? undefined);
      setToFilterJson(rule.toFilterJson ?? undefined);
      setNotifyOnCatchup(rule.notifyOnCatchup);
    } else if (open && !rule) {
      setName('New Rule');
      setFromFilterJson(undefined);
      setToFilterJson(undefined);
      setNotifyOnCatchup(false);
    }
  }, [open, rule]);

  const handleSave = useCallback(() => {
    const input: NotificationRuleSaveInput = {
      ...(rule && { id: rule.id }),
      projectId,
      name: name.trim() || 'Unnamed Rule',
      fromFilterJson: fromFilterJson ?? null,
      toFilterJson: toFilterJson ?? null,
      notifyOnCatchup,
      enabled: rule?.enabled ?? true,
    };
    void onSave(input);
    onClose();
  }, [rule, projectId, name, fromFilterJson, toFilterJson, notifyOnCatchup, onSave, onClose]);

  const handleDelete = useCallback(() => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    if (rule && onDelete) {
      void onDelete(rule.id);
      onClose();
    }
  }, [confirmingDelete, rule, onDelete, onClose]);

  const isValid = name.trim().length > 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{isEditing ? 'Edit Rule' : 'Create Rule'}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, pt: 1 }}>
          <TextField
            label="Rule Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog opens (WCAG 2.4.3)
            autoFocus
          />

          <FormControlLabel
            control={
              <Checkbox
                checked={notifyOnCatchup}
                onChange={(e) => setNotifyOnCatchup(e.target.checked)}
              />
            }
            label="Also notify for bulk catch-up/replay changes"
          />

          <Divider />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              From
            </Typography>
            <Typography variant="caption" sx={{ display: 'block', mb: 1, color: 'text.secondary' }}>
              Matches the task&apos;s state before the change. Leave empty to match any prior state.
            </Typography>
            <FilterBuilder
              filter={fromFilterJson}
              onChange={setFromFilterJson}
              states={states}
              types={types}
              tags={tags}
            />
          </Box>

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              To
            </Typography>
            <Typography variant="caption" sx={{ display: 'block', mb: 1, color: 'text.secondary' }}>
              Matches the task&apos;s state after the change. Leave empty to match any resulting
              state.
            </Typography>
            <FilterBuilder
              filter={toFilterJson}
              onChange={setToFilterJson}
              states={states}
              types={types}
              tags={tags}
            />
          </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between' }}>
        <Box>
          {isEditing && onDelete && (
            <Button onClick={handleDelete} color="error">
              {confirmingDelete ? 'Confirm Delete' : 'Delete Rule'}
            </Button>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} variant="contained" disabled={!isValid}>
            {isEditing ? 'Save' : 'Create'}
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
