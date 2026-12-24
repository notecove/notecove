/**
 * CLI Integration Dialog
 *
 * On macOS/Linux: simplified wrapper-script-based install/uninstall UI.
 * On Windows: shell-selection UI (unchanged).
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
import WarningIcon from '@mui/icons-material/Warning';

type ShellType = 'bash' | 'zsh' | 'fish' | 'powershell';

interface ShellInfo {
  type: ShellType;
  configPath: string | null;
  installed: boolean;
  available: boolean;
}

interface CliStatus {
  platform: string;
  installed: boolean;
  cliPath: string;
  cliExists: boolean;
  version: string;
  installPath?: string;
  localBinInPath?: boolean;
  shells?: ShellInfo[];
}

type DialogMode = 'install' | 'uninstall' | 'status' | 'reinstall';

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
  const [error, setError] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Windows-only state
  const [selectedShells, setSelectedShells] = useState<Set<ShellType>>(new Set());
  const [windowsResults, setWindowsResults] = useState<
    { shell: ShellType; success: boolean; error?: string }[] | null
  >(null);
  const [configPreview, setConfigPreview] = useState<{ config: string; shell: ShellType } | null>(
    null
  );

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    setWindowsResults(null);
    try {
      const cliStatus = await window.electronAPI.cliIntegration.getStatus();
      setStatus(cliStatus);

      // Windows: pre-select shells based on mode
      if (cliStatus.platform === 'win32' && cliStatus.shells) {
        if (mode === 'install') {
          const toInstall = cliStatus.shells
            .filter((s: ShellInfo) => s.available && !s.installed)
            .map((s: ShellInfo) => s.type);
          setSelectedShells(new Set(toInstall));
        } else if (mode === 'uninstall') {
          const toUninstall = cliStatus.shells
            .filter((s: ShellInfo) => s.installed)
            .map((s: ShellInfo) => s.type);
          setSelectedShells(new Set(toUninstall));
        }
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
      setActionResult(null);
      void loadStatus();
    }
  }, [open, loadStatus]);

  // -------------------------------------------------------------------------
  // macOS/Linux actions
  // -------------------------------------------------------------------------

  const handleInstallUnix = async () => {
    setOperating(true);
    setError(null);
    setActionResult(null);
    try {
      const result = await window.electronAPI.cliIntegration.install();
      if (result.success) {
        setActionResult({ success: true, message: 'CLI installed successfully.' });
        void loadStatus();
      } else {
        setActionResult({ success: false, message: result.error ?? 'Install failed.' });
      }
    } catch (err) {
      setActionResult({
        success: false,
        message: err instanceof Error ? err.message : 'Install failed.',
      });
    } finally {
      setOperating(false);
    }
  };

  const handleUninstallUnix = async () => {
    setOperating(true);
    setError(null);
    setActionResult(null);
    try {
      const result = await window.electronAPI.cliIntegration.uninstall();
      if (result.success) {
        setActionResult({ success: true, message: 'CLI removed successfully.' });
        void loadStatus();
      } else {
        setActionResult({ success: false, message: result.error ?? 'Uninstall failed.' });
      }
    } catch (err) {
      setActionResult({
        success: false,
        message: err instanceof Error ? err.message : 'Uninstall failed.',
      });
    } finally {
      setOperating(false);
    }
  };

  const handleReinstallUnix = async () => {
    setOperating(true);
    setError(null);
    setActionResult(null);
    try {
      const result = await window.electronAPI.cliIntegration.reinstall();
      if (result.success) {
        setActionResult({ success: true, message: 'CLI reinstalled successfully.' });
        void loadStatus();
      } else {
        setActionResult({ success: false, message: result.error ?? 'Reinstall failed.' });
      }
    } catch (err) {
      setActionResult({
        success: false,
        message: err instanceof Error ? err.message : 'Reinstall failed.',
      });
    } finally {
      setOperating(false);
    }
  };

  // -------------------------------------------------------------------------
  // Windows actions (unchanged)
  // -------------------------------------------------------------------------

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

  const handleInstallWindows = async () => {
    if (selectedShells.size === 0) return;
    setOperating(true);
    setError(null);
    setWindowsResults(null);
    try {
      const result = await window.electronAPI.cliIntegration.install(Array.from(selectedShells));
      setWindowsResults(result.results ?? []);
      void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Install failed');
    } finally {
      setOperating(false);
    }
  };

  const handleUninstallWindows = async () => {
    if (selectedShells.size === 0) return;
    setOperating(true);
    setError(null);
    setWindowsResults(null);
    try {
      const result = await window.electronAPI.cliIntegration.uninstall(Array.from(selectedShells));
      setWindowsResults(result.results ?? []);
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
      case 'reinstall':
        return 'Reinstall CLI';
    }
  };

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------

  const renderLoading = () => (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'center',
        py: 4,
      }}
    >
      <CircularProgress />
    </Box>
  );

  const renderUnixContent = () => {
    if (!status) return null;

    if (!status.cliExists) {
      return (
        <Alert severity="warning">
          CLI bundle not found. Please reinstall NoteCove to fix this issue.
        </Alert>
      );
    }

    if (mode === 'status') {
      return (
        <Box>
          <Box
            sx={{
              mb: 2,
            }}
          >
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              Version
            </Typography>
            <Typography variant="body1">{status.version}</Typography>
          </Box>

          <Box
            sx={{
              mb: 2,
            }}
          >
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              Status
            </Typography>
            {status.installed ? (
              <Chip icon={<CheckCircleIcon />} label="Installed" color="success" size="small" />
            ) : (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Not installed
              </Typography>
            )}
          </Box>

          {status.installPath && (
            <Box
              sx={{
                mb: 2,
              }}
            >
              <Typography
                variant="subtitle2"
                gutterBottom
                sx={{
                  color: 'text.secondary',
                }}
              >
                Install location
              </Typography>
              <Typography
                variant="body2"
                sx={{ fontFamily: 'monospace', bgcolor: 'action.hover', p: 1, borderRadius: 1 }}
              >
                {status.installPath}
              </Typography>
            </Box>
          )}

          {status.installPath && (
            <Alert severity="info" icon={<WarningIcon />}>
              <Typography variant="body2">
                Ensure <code>~/.local/bin</code> is in your $PATH to use the <code>notecove</code>{' '}
                command from the terminal:
              </Typography>
              <Box
                component="pre"
                sx={{
                  fontFamily: 'monospace',
                  fontSize: 11,
                  bgcolor: 'action.hover',
                  p: 1,
                  borderRadius: 1,
                  mt: 1,
                  mb: 0,
                }}
              >
                {'export PATH="$PATH:$HOME/.local/bin"'}
              </Box>
            </Alert>
          )}
        </Box>
      );
    }

    // Install / Uninstall / Reinstall mode
    const isInstallMode = mode === 'install';

    if (isInstallMode && status.installed && !actionResult) {
      return <Alert severity="info">CLI is already installed at {status.installPath}.</Alert>;
    }

    if (mode === 'uninstall' && !status.installed && !actionResult) {
      return <Alert severity="info">CLI is not currently installed.</Alert>;
    }

    return (
      <Box>
        {isInstallMode ? (
          <Box>
            <Typography
              variant="body2"
              component="p"
              sx={{
                color: 'text.secondary',
                mb: 2,
              }}
            >
              Installs a wrapper script at{' '}
              <Box component="code" sx={{ fontFamily: 'monospace' }}>
                {status.installPath}
              </Box>{' '}
              that forwards to the bundled CLI.
            </Typography>

            <Alert severity="info" icon={<WarningIcon />} sx={{ mb: 2 }}>
              <Typography variant="body2">
                Ensure <code>~/.local/bin</code> is in your $PATH to use the <code>notecove</code>{' '}
                command from the terminal:
              </Typography>
              <Box
                component="pre"
                sx={{
                  fontFamily: 'monospace',
                  fontSize: 11,
                  bgcolor: 'action.hover',
                  p: 1,
                  borderRadius: 1,
                  mt: 1,
                  mb: 0,
                }}
              >
                {'export PATH="$PATH:$HOME/.local/bin"'}
              </Box>
            </Alert>
          </Box>
        ) : mode === 'reinstall' ? (
          <Typography
            variant="body2"
            component="p"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Re-applies the wrapper script at{' '}
            <Box component="code" sx={{ fontFamily: 'monospace' }}>
              {status.installPath}
            </Box>
            , even if already installed.
          </Typography>
        ) : (
          <Typography
            variant="body2"
            component="p"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Removes the wrapper script at{' '}
            <Box component="code" sx={{ fontFamily: 'monospace' }}>
              {status.installPath}
            </Box>
            .
          </Typography>
        )}

        {actionResult && (
          <Alert
            severity={actionResult.success ? 'success' : 'error'}
            icon={actionResult.success ? <CheckCircleIcon /> : <ErrorIcon />}
          >
            {actionResult.message}
          </Alert>
        )}
      </Box>
    );
  };

  const renderWindowsContent = () => {
    if (!status?.shells) return null;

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
          <Box
            sx={{
              mb: 2,
            }}
          >
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              Version
            </Typography>
            <Typography variant="body1">{status.version}</Typography>
          </Box>

          <Box
            sx={{
              mb: 2,
            }}
          >
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              CLI Path
            </Typography>
            <Typography
              variant="body2"
              sx={{ fontFamily: 'monospace', bgcolor: 'action.hover', p: 1, borderRadius: 1 }}
            >
              {status.cliPath}
            </Typography>
          </Box>

          <Box
            sx={{
              mb: 2,
            }}
          >
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              Status
            </Typography>
            {installedShells.length > 0 ? (
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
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
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                CLI not installed in any shell
              </Typography>
            )}
          </Box>

          <Box>
            <Typography
              variant="subtitle2"
              gutterBottom
              sx={{
                color: 'text.secondary',
              }}
            >
              Available Shells
            </Typography>
            {availableShells.length > 0 ? (
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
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
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                No supported shells found
              </Typography>
            )}
          </Box>

          {configPreview && (
            <Box
              sx={{
                mt: 2,
              }}
            >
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
        <Typography
          variant="body2"
          component="p"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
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
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {shell.configPath}
                  </Typography>
                </Box>
              }
            />
          ))}
        </FormGroup>

        {windowsResults && (
          <Box
            sx={{
              mt: 2,
            }}
          >
            {windowsResults.map((r) => (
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

        {mode === 'install' && selectedShells.size > 0 && !windowsResults && (
          <Box
            sx={{
              mt: 2,
            }}
          >
            <Alert severity="info">
              <Typography variant="body2">
                The CLI configuration will be added to your shell config files. A backup will be
                created before any modifications.
              </Typography>
            </Alert>
          </Box>
        )}

        {mode === 'uninstall' && selectedShells.size > 0 && !windowsResults && (
          <Box
            sx={{
              mt: 2,
            }}
          >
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

  const renderContent = () => {
    if (loading) return renderLoading();
    if (error) return <Alert severity="error">{error}</Alert>;
    if (!status) return <Alert severity="warning">Unable to load CLI status</Alert>;

    return status.platform === 'win32' ? renderWindowsContent() : renderUnixContent();
  };

  // -------------------------------------------------------------------------
  // Dialog actions
  // -------------------------------------------------------------------------

  const isWindows = status?.platform === 'win32';

  const renderActions = () => {
    if (mode === 'status') {
      return <Button onClick={onClose}>Close</Button>;
    }

    if (isWindows) {
      return (
        <>
          <Button onClick={onClose} disabled={operating}>
            {windowsResults ? 'Close' : 'Cancel'}
          </Button>
          {!windowsResults && (
            <Button
              variant="contained"
              color={mode === 'install' ? 'primary' : 'error'}
              onClick={() =>
                void (mode === 'install' ? handleInstallWindows() : handleUninstallWindows())
              }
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
      );
    }

    // macOS/Linux
    const isDone = actionResult?.success === true;
    const actionLabel =
      mode === 'install' ? 'Install' : mode === 'reinstall' ? 'Reinstall' : 'Uninstall';
    const actionHandler =
      mode === 'install'
        ? handleInstallUnix
        : mode === 'reinstall'
          ? handleReinstallUnix
          : handleUninstallUnix;
    return (
      <>
        <Button onClick={onClose} disabled={operating}>
          {isDone ? 'Close' : 'Cancel'}
        </Button>
        {!isDone && (
          <Button
            variant="contained"
            color={mode === 'uninstall' ? 'error' : 'primary'}
            onClick={() => void actionHandler()}
            disabled={
              operating ||
              loading ||
              !status?.cliExists ||
              (mode === 'install' && !!status?.installed) ||
              (mode === 'uninstall' && !status?.installed)
            }
          >
            {operating ? <CircularProgress size={20} /> : actionLabel}
          </Button>
        )}
      </>
    );
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{getTitle()}</DialogTitle>
      <DialogContent dividers>{renderContent()}</DialogContent>
      <DialogActions>{renderActions()}</DialogActions>
    </Dialog>
  );
};
