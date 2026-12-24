/**
 * CLI Auth Settings Component
 *
 * Displays and manages CLI authorization keys.
 * Users can view scope details, reveal secrets, and revoke individual or all keys.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  Button,
  Alert,
  CircularProgress,
  Paper,
  IconButton,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import {
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  DeleteForever as RevokeIcon,
} from '@mui/icons-material';
import type {
  CLIAuthorization,
  CLIAccessScope,
  StorageAccess,
  ProjectAccess,
} from '../../types/electron/cli-types';

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatProjectScope(projects: ProjectAccess): React.ReactNode {
  if (projects.mode === 'all') {
    return <Chip label="All projects" size="small" color="primary" variant="outlined" />;
  }
  return (
    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
      {projects.allowedSlugs.map((slug) => (
        <Chip key={slug} label={slug} size="small" variant="outlined" />
      ))}
    </Box>
  );
}

function formatStorageScope(storage: StorageAccess): React.ReactNode {
  switch (storage.mode) {
    case 'none':
      return (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          No notes access
        </Typography>
      );
    case 'all':
      return (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          All notes
        </Typography>
      );
    case 'sd-scoped':
      return (
        <Box>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            SD-scoped
          </Typography>
          {storage.allowedSdIds && storage.allowedSdIds.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              SDs: {storage.allowedSdIds.join(', ')}
            </Typography>
          )}
        </Box>
      );
    case 'folder-scoped':
      return (
        <Box>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Folder-scoped
          </Typography>
          {storage.allowedSdIds && storage.allowedSdIds.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}
            >
              SDs: {storage.allowedSdIds.join(', ')}
            </Typography>
          )}
          {storage.folderAccess && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}
            >
              Folders:{' '}
              {storage.folderAccess.mode === 'all'
                ? 'All'
                : `${storage.folderAccess.allowedFolderIds.length} folder(s)`}
              {storage.folderAccess.inheritSubfolders && ' (+ subfolders)'}
            </Typography>
          )}
        </Box>
      );
    default:
      return null;
  }
}

function ScopeDisplay({ scope }: { scope: CLIAccessScope }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            fontWeight: 600,
          }}
        >
          Projects
        </Typography>
        {formatProjectScope(scope.projects)}
      </Box>
      <Box>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            fontWeight: 600,
          }}
        >
          Notes
        </Typography>
        {formatStorageScope(scope.storage)}
      </Box>
    </Box>
  );
}

function SecretDisplay({ secret }: { secret: string }) {
  const [visible, setVisible] = useState(false);
  const masked = '••••••••••••••••';

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography
        variant="body2"
        sx={{
          fontFamily: 'monospace',
          fontSize: '0.75rem',
          wordBreak: 'break-all',
          maxWidth: 300,
        }}
      >
        {visible ? secret : masked}
      </Typography>
      <IconButton
        size="small"
        onClick={() => setVisible(!visible)}
        title={visible ? 'Hide secret' : 'Show secret'}
      >
        {visible ? (
          <VisibilityOffIcon sx={{ fontSize: 16 }} />
        ) : (
          <VisibilityIcon sx={{ fontSize: 16 }} />
        )}
      </IconButton>
    </Box>
  );
}

export function CLIAuthSettings(): React.ReactElement {
  const [authorizations, setAuthorizations] = useState<CLIAuthorization[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [revokeAllOpen, setRevokeAllOpen] = useState(false);

  const loadAuthorizations = useCallback(async () => {
    try {
      const auths = await window.electronAPI.cliAuth.listAuthorizations();
      setAuthorizations(auths);
    } catch (error) {
      console.error('Failed to load CLI authorizations:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthorizations();
  }, [loadAuthorizations]);

  const handleRevoke = async (cwd: string) => {
    try {
      await window.electronAPI.cliAuth.revokeAuthorization(cwd);
      setRevokeTarget(null);
      await loadAuthorizations();
    } catch (error) {
      console.error('Failed to revoke CLI authorization:', error);
    }
  };

  const handleRevokeAll = async () => {
    try {
      for (const auth of authorizations) {
        await window.electronAPI.cliAuth.revokeAuthorization(auth.cwd);
      }
      setRevokeAllOpen(false);
      await loadAuthorizations();
    } catch (error) {
      console.error('Failed to revoke all CLI authorizations:', error);
    }
  };

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          p: 3,
        }}
      >
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="h6" component="h3" gutterBottom>
        CLI Authorization Keys
      </Typography>

      <Alert severity="info" sx={{ mb: 3 }}>
        CLI keys allow command-line tools to access your NoteCove data. Each key is scoped to a
        working directory and has specific project and notes permissions.
      </Alert>

      {authorizations.length === 0 ? (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          No CLI authorization keys have been issued. Use{' '}
          <Typography component="code" variant="body2" sx={{ fontFamily: 'monospace' }}>
            notecove init
          </Typography>{' '}
          from a terminal to create one.
        </Typography>
      ) : (
        <>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: 2,
            }}
          >
            <Typography variant="subtitle1">Active Keys ({authorizations.length})</Typography>
            <Button
              variant="outlined"
              size="small"
              color="error"
              onClick={() => setRevokeAllOpen(true)}
            >
              Revoke All
            </Button>
          </Box>

          {authorizations.map((auth) => (
            <Paper key={auth.cwd} variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    variant="body1"
                    sx={{
                      fontWeight: 600,
                      fontFamily: 'monospace',
                      fontSize: '0.85rem',
                      wordBreak: 'break-all',
                    }}
                  >
                    {auth.cwd}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      display: 'block',
                      mb: 1,
                    }}
                  >
                    Created {formatDate(auth.createdAt)}
                  </Typography>

                  <ScopeDisplay scope={auth.scope} />

                  <Box sx={{ mt: 1 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        fontWeight: 600,
                      }}
                    >
                      Secret
                    </Typography>
                    <SecretDisplay secret={auth.sharedSecret} />
                  </Box>
                </Box>

                <Button
                  variant="outlined"
                  size="small"
                  color="error"
                  startIcon={<RevokeIcon />}
                  onClick={() => setRevokeTarget(auth.cwd)}
                  sx={{ ml: 2, flexShrink: 0 }}
                >
                  Revoke
                </Button>
              </Box>
            </Paper>
          ))}
        </>
      )}

      {/* Revoke Single Confirmation Dialog */}
      <Dialog
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        aria-labelledby="revoke-cli-dialog-title"
      >
        <DialogTitle id="revoke-cli-dialog-title">Revoke CLI Authorization</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to revoke the CLI key for <strong>{revokeTarget}</strong>? The CLI
            at this directory will lose access.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevokeTarget(null)}>Cancel</Button>
          <Button
            onClick={() => {
              if (revokeTarget) void handleRevoke(revokeTarget);
            }}
            color="error"
            variant="contained"
          >
            Revoke
          </Button>
        </DialogActions>
      </Dialog>

      {/* Revoke All Confirmation Dialog */}
      <Dialog
        open={revokeAllOpen}
        onClose={() => setRevokeAllOpen(false)}
        aria-labelledby="revoke-all-cli-dialog-title"
      >
        <DialogTitle id="revoke-all-cli-dialog-title">Revoke All CLI Authorizations</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to revoke all {authorizations.length} CLI authorization
            {authorizations.length !== 1 ? ' keys' : ' key'}? All CLI sessions will lose access.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevokeAllOpen(false)}>Cancel</Button>
          <Button onClick={() => void handleRevokeAll()} color="error" variant="contained">
            Revoke All
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
