/**
 * ProjectSettingsPanel Component
 *
 * Panel for viewing and editing project settings:
 * - Project name, description
 * - Default folder
 * - State configurations
 * - Type configurations
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Button,
  TextField,
  Typography,
  CircularProgress,
  Alert,
  Divider,
  IconButton,
  Switch,
  FormControlLabel,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  useProject,
  useProjectStates,
  useProjectTypes,
  useProjectFieldVisibility,
} from '../../hooks/useTasks';
import { useStorageDirectories } from '../../contexts/StorageDirectoryContext';
import {
  FolderPickerList,
  type FolderData,
  type SDFolders,
} from '../FolderPickerDialog/FolderPickerList';
import { StateConfigList } from './StateConfigList';
import { TypeConfigList } from './TypeConfigList';
import type { TaskFieldVisibilityConfig } from '../../types/electron';

interface ProjectSettingsPanelProps {
  projectId: string;
  onClose: () => void;
}

export const ProjectSettingsPanel: React.FC<ProjectSettingsPanelProps> = ({
  projectId,
  onClose,
}) => {
  const { project, loading: projectLoading } = useProject(projectId);
  const { getSdName } = useStorageDirectories();
  const {
    states,
    loading: statesLoading,
    addState,
    updateState,
    removeState,
    reorderStates,
  } = useProjectStates(projectId);
  const {
    types,
    loading: typesLoading,
    addType,
    updateType,
    removeType,
    reorderTypes,
  } = useProjectTypes(projectId);
  const { fieldVisibility, setField } = useProjectFieldVisibility(projectId);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultFolderId, setDefaultFolderId] = useState<string>('');

  const [folders, setFolders] = useState<FolderData[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  // Initialize form when project loads
  useEffect(() => {
    if (project) {
      setName(project.name);
      setDescription(project.description ?? '');
      setDefaultFolderId(project.defaultFolderId ?? '');
    }
  }, [project]);

  // Load folders for the project's SD
  useEffect(() => {
    if (!project?.sdId) return;

    const loadFolders = async () => {
      try {
        setLoadingFolders(true);
        const folderList = await window.electronAPI.folder.list(project.sdId);
        setFolders(folderList.filter((f) => !f.deleted));
      } catch (err) {
        console.error('Failed to load folders:', err);
      } finally {
        setLoadingFolders(false);
      }
    };

    void loadFolders();
  }, [project?.sdId]);

  // Track changes
  useEffect(() => {
    if (project) {
      const changed =
        name !== project.name ||
        description !== (project.description ?? '') ||
        defaultFolderId !== (project.defaultFolderId ?? '');
      setHasChanges(changed);
    }
  }, [name, description, defaultFolderId, project]);

  const handleSave = useCallback(async () => {
    if (!project || !hasChanges) return;

    setSaving(true);
    setError(null);

    try {
      await window.electronAPI.project.update(project.id, {
        name: name.trim(),
        description: description.trim() || null,
        defaultFolderId: defaultFolderId || null,
      });
      setHasChanges(false);
    } catch (err) {
      console.error('Failed to save project:', err);
      setError(err instanceof Error ? err.message : 'Failed to save project');
    } finally {
      setSaving(false);
    }
  }, [project, name, description, defaultFolderId, hasChanges]);

  const sdFolders: SDFolders[] = project
    ? [
        {
          sdId: project.sdId,
          sdName: getSdName(project.sdId) ?? project.sdId,
          folders,
        },
      ]
    : [];

  const loading = projectLoading || statesLoading || typesLoading;

  if (loading && !project) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: 200,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (!project) {
    return (
      <Box>
        <Alert severity="error">Project not found</Alert>
        <Button onClick={onClose} sx={{ mt: 2 }}>
          Go Back
        </Button>
      </Box>
    );
  }

  return (
    <Box>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          mb: 2,
        }}
      >
        <IconButton onClick={onClose} sx={{ mr: 1 }} aria-label="Back">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>
          {project.name} Settings
        </Typography>
        <Typography
          variant="caption"
          sx={{
            fontFamily: 'monospace',
            bgcolor: 'action.selected',
            px: 1,
            py: 0.5,
            borderRadius: 0.5,
          }}
        >
          {project.slugPrefix}
        </Typography>
        <Typography
          variant="caption"
          sx={{
            bgcolor: 'action.selected',
            px: 1,
            py: 0.5,
            borderRadius: 0.5,
            ml: 1,
            color: 'text.secondary',
          }}
        >
          {getSdName(project.sdId) ?? project.sdId}
        </Typography>
      </Box>

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          onClose={() => {
            setError(null);
          }}
        >
          {error}
        </Alert>
      )}

      {/* Basic Settings */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mb: 3 }}>
        <TextField
          label="Project Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
          fullWidth
          disabled={saving}
        />

        <TextField
          label="Description"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
          }}
          fullWidth
          multiline
          rows={2}
          disabled={saving}
        />

        <Box>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 0.5,
            }}
          >
            Default Folder
          </Typography>
          <Button
            variant="outlined"
            size="small"
            aria-label="Default Folder"
            disabled={saving || loadingFolders}
            onClick={() => {
              setFolderPickerOpen((prev) => !prev);
            }}
            sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
          >
            {loadingFolders ? (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                }}
              >
                <CircularProgress size={14} />
                Loading…
              </Box>
            ) : defaultFolderId ? (
              (folders.find((f) => f.id === defaultFolderId)?.name ?? 'Unknown folder')
            ) : (
              <Typography
                component="span"
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                None
              </Typography>
            )}
          </Button>
          {folderPickerOpen && (
            <FolderPickerList
              folders={sdFolders}
              selectedSdId={defaultFolderId ? project.sdId : undefined}
              selectedFolderId={defaultFolderId || null}
              onSelect={(_sdId, folderId) => {
                setDefaultFolderId(folderId ?? '');
                setFolderPickerOpen(false);
              }}
              maxHeight={240}
            />
          )}
        </Box>

        {hasChanges && (
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'flex-end',
            }}
          >
            <Button
              variant="contained"
              onClick={() => {
                void handleSave();
              }}
              disabled={saving}
              startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </Box>
        )}
      </Box>

      <Divider sx={{ my: 3 }} />

      {/* States Configuration */}
      <Box
        sx={{
          mb: 3,
        }}
      >
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 'bold',
            mb: 2,
          }}
        >
          Workflow States
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Define the states tasks can be in (e.g., Open, In Progress, Done). Terminal states
          indicate completion.
        </Typography>
        <StateConfigList
          states={states}
          loading={statesLoading}
          onAdd={addState}
          onUpdate={updateState}
          onRemove={removeState}
          onReorder={reorderStates}
        />
      </Box>

      <Divider sx={{ my: 3 }} />

      {/* Types Configuration */}
      <Box
        sx={{
          mb: 3,
        }}
      >
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 'bold',
            mb: 2,
          }}
        >
          Task Types
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Define task types to categorize tasks (e.g., Bug, Feature, Chore).
        </Typography>
        <TypeConfigList
          types={types}
          loading={typesLoading}
          onAdd={addType}
          onUpdate={updateType}
          onRemove={removeType}
          onReorder={reorderTypes}
        />
      </Box>

      <Divider sx={{ my: 3 }} />

      {/* Task Fields Configuration */}
      <Box>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 'bold',
            mb: 2,
          }}
        >
          Task Fields
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Choose which fields are visible in task lists and cards for this project.
        </Typography>
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          {(
            [
              ['slug', 'Task ID (slug)'],
              ['typeBadge', 'Type badge'],
              ['tags', 'Tags'],
              ['folderPath', 'Folder path'],
              ['priority', 'Priority'],
              ['modifiedTime', 'Last modified time'],
              ['relationships', 'Relationships (blockers / discovered-from)'],
              ['discussion', 'Discussion (comment count)'],
              ['assignee', 'Assignee'],
            ] as Array<[keyof TaskFieldVisibilityConfig, string]>
          ).map(([field, label]) => (
            <FormControlLabel
              key={field as string}
              control={
                <Switch
                  checked={fieldVisibility[field]}
                  onChange={(e) => {
                    void setField(field, e.target.checked);
                  }}
                  size="small"
                />
              }
              label={label}
            />
          ))}
        </Box>
      </Box>
    </Box>
  );
};
