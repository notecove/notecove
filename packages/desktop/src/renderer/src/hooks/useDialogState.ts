/**
 * Hook for dialog open/close state and CLI auth management.
 *
 * Manages settings, feature flags, CLI dialog states, and CLI auth
 * request/approve/deny lifecycle.
 */

import { useState, useEffect, useCallback } from 'react';
import type { CLIAuthRequest } from '../components/CLIAuthDialog';

interface DialogState {
  settingsOpen: boolean;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  featureFlagsOpen: boolean;
  setFeatureFlagsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cliDialogOpen: boolean;
  setCliDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cliDialogMode: 'install' | 'uninstall' | 'status' | 'reinstall';
  setCliDialogMode: React.Dispatch<
    React.SetStateAction<'install' | 'uninstall' | 'status' | 'reinstall'>
  >;
  remoteCliInstallDialogOpen: boolean;
  setRemoteCliInstallDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  remoteHeadlessInstallDialogOpen: boolean;
  setRemoteHeadlessInstallDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  manageRemoteInstallsDialogOpen: boolean;
  setManageRemoteInstallsDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cliAuthRequest: CLIAuthRequest | null;
  handleCLIAuthApprove: () => void;
  handleCLIAuthDeny: () => void;
}

export function useDialogState(): DialogState {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [featureFlagsOpen, setFeatureFlagsOpen] = useState(false);
  const [cliDialogOpen, setCliDialogOpen] = useState(false);
  const [cliDialogMode, setCliDialogMode] = useState<
    'install' | 'uninstall' | 'status' | 'reinstall'
  >('status');
  const [remoteCliInstallDialogOpen, setRemoteCliInstallDialogOpen] = useState(false);
  const [remoteHeadlessInstallDialogOpen, setRemoteHeadlessInstallDialogOpen] = useState(false);
  const [manageRemoteInstallsDialogOpen, setManageRemoteInstallsDialogOpen] = useState(false);
  const [cliAuthRequest, setCLIAuthRequest] = useState<CLIAuthRequest | null>(null);

  // Listen for CLI auth requests
  useEffect(() => {
    const cleanup = window.electronAPI.cliAuth.onAuthRequest((request) => {
      setCLIAuthRequest(request);
    });
    return cleanup;
  }, []);

  const handleCLIAuthApprove = useCallback(() => {
    if (cliAuthRequest) {
      window.electronAPI.cliAuth.approveAuthRequest(cliAuthRequest.requestId);
      setCLIAuthRequest(null);
    }
  }, [cliAuthRequest]);

  const handleCLIAuthDeny = useCallback(() => {
    if (cliAuthRequest) {
      window.electronAPI.cliAuth.denyAuthRequest(cliAuthRequest.requestId);
      setCLIAuthRequest(null);
    }
  }, [cliAuthRequest]);

  return {
    settingsOpen,
    setSettingsOpen,
    featureFlagsOpen,
    setFeatureFlagsOpen,
    cliDialogOpen,
    setCliDialogOpen,
    cliDialogMode,
    setCliDialogMode,
    remoteCliInstallDialogOpen,
    setRemoteCliInstallDialogOpen,
    remoteHeadlessInstallDialogOpen,
    setRemoteHeadlessInstallDialogOpen,
    manageRemoteInstallsDialogOpen,
    setManageRemoteInstallsDialogOpen,
    cliAuthRequest,
    handleCLIAuthApprove,
    handleCLIAuthDeny,
  };
}
