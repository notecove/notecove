/**
 * ProjectSettingsDialog Component
 *
 * Dialog wrapper around ProjectSettingsPanel for use from the left nav.
 * Replaces the inline panel view that was previously in ProjectsSettings.
 */

import React from 'react';
import { Dialog, DialogContent } from '@mui/material';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';

interface ProjectSettingsDialogProps {
  open: boolean;
  projectId: string | null;
  onClose: () => void;
}

export const ProjectSettingsDialog: React.FC<ProjectSettingsDialogProps> = ({
  open,
  projectId,
  onClose,
}) => {
  if (!projectId) return null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      slotProps={{
        paper: { sx: { height: '600px' } },
      }}
    >
      <DialogContent>
        <ProjectSettingsPanel projectId={projectId} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
};
