/**
 * CLI Integration Dialog
 *
 * Modal dialog for installing, uninstalling, and viewing CLI status.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Checkbox,
  FormControlLabel,
  FormGroup,
  Alert,
  CircularProgress,
  Chip,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import TerminalIcon from '@mui/icons-material/Terminal';
import type { ShellInfo } from '../../types/electron';

type ShellType = 'bash' | 'zsh' | 'fish' | 'powershell';

interface ShellInfo {
  type: ShellType;
  configPath: string | null;
  installed: boolean;
  available: boolean;
}

interface CliStatus {
  installed: boolean;
  shells: ShellInfo[];
  cliPath: string;
  cliExists: boolean;
  version: string;
}

type DialogMode = 'install' | 'uninstall' | 'status';

interface CliDialogProps {
  open: boolean;
  mode: DialogMode;
  onClose: () => void;
}

const shellLabels: Record<ShellType, string> = {
  bash: 'Bash',
  zsh: 'Zsh',
  fish: 'Fish',
  powershell: 'PowerShell',
};

export const CliDialog: React.FC<CliDialogProps> = ({ open, mode, onClose }) => {
  const [loading, setLoading] = useState(true);
  const [operating, setOperating] = useState(false);
  const [status, setStatus] = useState<CliStatus | null>(null);
  const [selectedShells, setSelectedShells] = useState<Set<ShellType>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<
    { shell: ShellType; success: boolean; error?: string }[] | null
  >(null);
  const [configPreview, setConfigPreview] = useState<{ config: string; shell: ShellType } | null>(
    null
  );

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResults(null);
    try {
      const cliStatus = await window.electronAPI.cliIntegration.getStatus();
      setStatus(cliStatus);

      // Pre-select shells based on mode
      if (mode === 'install') {
        // Select all available but not-yet-installed shells
        const toInstall = cliStatus.shells
          .filter((s: ShellInfo) => s.available && !s.installed)
          .map((s: ShellInfo) => s.type);
        setSelectedShells(new Set(toInstall));
      } else if (mode === 'uninstall') {
        // Select all installed shells
        const toUninstall = cliStatus.shells
          .filter((s: ShellInfo) => s.installed)
          .map((s: ShellInfo) => s.type);
        setSelectedShells(new Set(toUninstall));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CLI status');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (open) {
      setConfigPreview(null);
      void loadStatus();
    }
  }, [open, loadStatus]);

  const handleShellToggle = (shell: ShellType) => {
    setSelectedShells((prev) => {
      const next = new Set(prev);
      if (next.has(shell)) {
        next.delete(shell);
      } else {
        next.add(shell);
      }
      return next;
    });
  };

  const handleInstall = async () => {
    if (selectedShells.size === 0) return;

    setOperating(true);
    setError(null);
    setResults(null);

    try {
      const result = await window.electronAPI.cliIntegration.install(Array.from(selectedShells));
      setResults(result.results);
      // Reload status to reflect changes
      void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Install failed');
    } finally {
      setOperating(false);
    }
  };

  const handleUninstall = async () => {
    if (selectedShells.size === 0) return;

    setOperating(true);
    setError(null);
    setResults(null);

    try {
      const result = await window.electronAPI.cliIntegration.uninstall(Array.from(selectedShells));
      setResults(result.results);
      // Reload status to reflect changes
      void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uninstall failed');
    } finally {
      setOperating(false);
    }
  };

  const handlePreviewConfig = async (shell: ShellType) => {
    try {
      const result = await window.electronAPI.cliIntegration.getConfig(shell);
      setConfigPreview({ config: result.config, shell });
    } catch (err) {
      console.error('Failed to get config preview:', err);
    }
  };

  const getTitle = () => {
    switch (mode) {
      case 'install':
        return 'Install CLI';
      case 'uninstall':
        return 'Uninstall CLI';
      case 'status':
        return 'CLI Status';
    }
  };

  const renderContent = () => {
    if (loading) {
      return (
        <Box display="flex" justifyContent="center" py={4}>
          <CircularProgress />
        </Box>
      );
    }

    if (error) {
      return <Alert severity="error">{error}</Alert>;
    }

    if (!status) {
      return <Alert severity="warning">Unable to load CLI status</Alert>;
    }

    if (!status.cliExists) {
      return (
        <Alert severity="warning">
          CLI bundle not found. Please reinstall NoteCove to fix this issue.
        </Alert>
      );
    }

    const availableShells = status.shells.filter((s) => s.available);
    const installedShells = status.shells.filter((s) => s.installed);

    if (mode === 'status') {
      return (
        <Box>
          <Box mb={2}>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Version
            </Typography>
            <Typography variant="body1">{status.version}</Typography>
          </Box>

          <Box mb={2}>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              CLI Path
            </Typography>
            <Typography
              variant="body2"
              sx={{ fontFamily: 'monospace', bgcolor: 'action.hover', p: 1, borderRadius: 1 }}
            >
              {status.cliPath}
            </Typography>
          </Box>

          <Box mb={2}>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Status
            </Typography>
            {installedShells.length > 0 ? (
              <Box display="flex" flexWrap="wrap" gap={1}>
                {installedShells.map((shell) => (
                  <Chip
                    key={shell.type}
                    icon={<CheckCircleIcon />}
                    label={shellLabels[shell.type]}
                    color="success"
                    size="small"
                  />
                ))}
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                CLI not installed in any shell
              </Typography>
            )}
          </Box>

          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Available Shells
            </Typography>
            {availableShells.length > 0 ? (
              <Box display="flex" flexWrap="wrap" gap={1}>
                {availableShells.map((shell) => (
                  <Chip
                    key={shell.type}
                    icon={<TerminalIcon />}
                    label={shellLabels[shell.type]}
                    variant={shell.installed ? 'filled' : 'outlined'}
                    size="small"
                    onClick={() => void handlePreviewConfig(shell.type)}
                  />
                ))}
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                No supported shells found
              </Typography>
            )}
          </Box>

          {configPreview && (
            <Box mt={2}>
              <Accordion defaultExpanded>
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography variant="subtitle2">
                    Shell Config Preview ({shellLabels[configPreview.shell]})
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Box
                    component="pre"
                    sx={{
                      fontFamily: 'monospace',
                      fontSize: 11,
                      bgcolor: 'action.hover',
                      p: 1.5,
                      borderRadius: 1,
                      overflow: 'auto',
                      maxHeight: 200,
                      m: 0,
                    }}
                  >
                    {configPreview.config}
                  </Box>
                </AccordionDetails>
              </Accordion>
            </Box>
          )}
        </Box>
      );
    }

    // Install or Uninstall mode
    const shellsToShow =
      mode === 'install'
        ? availableShells.filter((s) => !s.installed)
        : availableShells.filter((s) => s.installed);

    if (shellsToShow.length === 0) {
      return (
        <Alert severity="info">
          {mode === 'install'
            ? 'CLI is already installed in all available shells'
            : 'CLI is not installed in any shell'}
        </Alert>
      );
    }

    return (
      <Box>
        <Typography variant="body2" color="text.secondary" paragraph>
          {mode === 'install'
            ? 'Select which shells to add the NoteCove CLI to:'
            : 'Select which shells to remove the NoteCove CLI from:'}
        </Typography>

        <FormGroup>
          {shellsToShow.map((shell) => (
            <FormControlLabel
              key={shell.type}
              control={
                <Checkbox
                  checked={selectedShells.has(shell.type)}
                  onChange={() => handleShellToggle(shell.type)}
                  disabled={operating}
                />
              }
              label={
                <Box>
                  <Typography variant="body1">{shellLabels[shell.type]}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {shell.configPath}
                  </Typography>
                </Box>
              }
            />
          ))}
        </FormGroup>

        {results && (
          <Box mt={2}>
            {results.map((r) => (
              <Alert
                key={r.shell}
                severity={r.success ? 'success' : 'error'}
                icon={r.success ? <CheckCircleIcon /> : <ErrorIcon />}
                sx={{ mb: 1 }}
              >
                <Typography variant="body2">
                  {shellLabels[r.shell]}:{' '}
                  {r.success ? (mode === 'install' ? 'Installed' : 'Uninstalled') : r.error}
                </Typography>
              </Alert>
            ))}
          </Box>
        )}

        {mode === 'install' && selectedShells.size > 0 && !results && (
          <Box mt={2}>
            <Alert severity="info">
              <Typography variant="body2">
                The CLI configuration will be added to your shell config files. A backup will be
                created before any modifications.
              </Typography>
            </Alert>
          </Box>
        )}

        {mode === 'uninstall' && selectedShells.size > 0 && !results && (
          <Box mt={2}>
            <Alert severity="warning">
              <Typography variant="body2">
                This will remove the NoteCove CLI configuration from your shell config files. A
                backup will be created before any modifications.
              </Typography>
            </Alert>
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{getTitle()}</DialogTitle>
      <DialogContent dividers>{renderContent()}</DialogContent>
      <DialogActions>
        {mode === 'status' ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={operating}>
              {results ? 'Close' : 'Cancel'}
            </Button>
            {!results && (
              <Button
                variant="contained"
                color={mode === 'install' ? 'primary' : 'error'}
                onClick={() => void (mode === 'install' ? handleInstall() : handleUninstall())}
                disabled={operating || selectedShells.size === 0 || loading}
              >
                {operating ? (
                  <CircularProgress size={20} />
                ) : mode === 'install' ? (
                  'Install'
                ) : (
                  'Uninstall'
                )}
              </Button>
            )}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};
