/**
 * CLI Auth Settings Tests
 *
 * Tests for managing CLI authorization keys in the Settings dialog.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CLIAuthSettings } from '../CLIAuthSettings';

const mockElectronAPI = {
  cliAuth: {
    listAuthorizations: jest.fn().mockResolvedValue([]),
    revokeAuthorization: jest.fn().mockResolvedValue(undefined),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
});

const sampleAuth = {
  version: 2 as const,
  cwd: '/Users/drew/projects/myapp',
  sharedSecret: 'abc123def456abc123def456abc123def456abc123def456abc123def456abcd',
  createdAt: 1700000000000,
  scope: {
    projects: {
      mode: 'allowlist' as const,
      allowedSlugs: ['MYAPP', 'BACKEND'],
    },
    storage: {
      mode: 'folder-scoped' as const,
      allowedSdIds: ['sd-1'],
      folderAccess: {
        mode: 'allowlist' as const,
        allowedFolderIds: ['folder-1', 'folder-2'],
        inheritSubfolders: true,
      },
    },
  },
};

const sampleAuthAllAccess = {
  version: 2 as const,
  cwd: '/Users/drew/projects/fullaccess',
  sharedSecret: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
  createdAt: 1700100000000,
  scope: {
    projects: {
      mode: 'all' as const,
      allowedSlugs: [],
    },
    storage: {
      mode: 'all' as const,
    },
  },
};

const sampleAuthNoStorage = {
  version: 2 as const,
  cwd: '/Users/drew/projects/tasks-only',
  sharedSecret: '0000000000000000000000000000000000000000000000000000000000000000',
  createdAt: 1700200000000,
  scope: {
    projects: {
      mode: 'allowlist' as const,
      allowedSlugs: ['PROJ'],
    },
    storage: {
      mode: 'none' as const,
    },
  },
};

describe('CLIAuthSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([]);
  });

  describe('Initial Rendering', () => {
    it('should display the heading', async () => {
      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('CLI Authorization Keys')).toBeInTheDocument();
      });
    });

    it('should load authorizations on mount', async () => {
      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(mockElectronAPI.cliAuth.listAuthorizations).toHaveBeenCalledTimes(1);
      });
    });

    it('should show empty state when no keys exist', async () => {
      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(
          screen.getByText(/No CLI authorization keys have been issued/)
        ).toBeInTheDocument();
      });
    });
  });

  describe('Authorization List', () => {
    it('should display authorization details', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
      });
    });

    it('should display creation date', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        // Should show a formatted date
        expect(screen.getByText(/Nov.*2023/)).toBeInTheDocument();
      });
    });

    it('should display multiple authorizations', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([
        sampleAuth,
        sampleAuthAllAccess,
      ]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
        expect(screen.getByText('/Users/drew/projects/fullaccess')).toBeInTheDocument();
      });
    });
  });

  describe('Scope Display', () => {
    it('should show allowlist project scope with slugs', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('MYAPP')).toBeInTheDocument();
        expect(screen.getByText('BACKEND')).toBeInTheDocument();
      });
    });

    it('should show "All projects" for all-access project scope', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuthAllAccess]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('All projects')).toBeInTheDocument();
      });
    });

    it('should show storage access mode', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText(/folder-scoped/i)).toBeInTheDocument();
      });
    });

    it('should show "No notes access" for none mode', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuthNoStorage]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('No notes access')).toBeInTheDocument();
      });
    });

    it('should show "All notes" for all mode', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuthAllAccess]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('All notes')).toBeInTheDocument();
      });
    });
  });

  describe('Secret Display', () => {
    it('should show masked secret by default', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        // Should show masked version (dots/bullets)
        expect(screen.getByText(/^[•]+$/)).toBeInTheDocument();
      });
    });

    it('should reveal secret when show button is clicked', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText(/^[•]+$/)).toBeInTheDocument();
      });

      const showButton = screen.getByTitle('Show secret');
      fireEvent.click(showButton);

      expect(screen.getByText(sampleAuth.sharedSecret)).toBeInTheDocument();
    });

    it('should hide secret when hide button is clicked', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText(/^[•]+$/)).toBeInTheDocument();
      });

      // Show then hide
      fireEvent.click(screen.getByTitle('Show secret'));
      expect(screen.getByText(sampleAuth.sharedSecret)).toBeInTheDocument();

      fireEvent.click(screen.getByTitle('Hide secret'));
      expect(screen.queryByText(sampleAuth.sharedSecret)).not.toBeInTheDocument();
    });
  });

  describe('Revoke Single Key', () => {
    it('should show confirmation dialog when revoke is clicked', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
      });

      const revokeButton = screen.getByRole('button', { name: /^Revoke$/ });
      fireEvent.click(revokeButton);

      await waitFor(() => {
        expect(screen.getByText(/Are you sure you want to revoke/)).toBeInTheDocument();
      });
    });

    it('should revoke key after confirmation', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /^Revoke$/ }));

      await waitFor(() => {
        expect(screen.getByText(/Are you sure you want to revoke/)).toBeInTheDocument();
      });

      // Click confirm in the dialog — there are now two "Revoke" buttons (card + dialog)
      const revokeButtons = screen.getAllByRole('button', { name: /^Revoke$/ });
      fireEvent.click(revokeButtons[revokeButtons.length - 1]!);

      await waitFor(() => {
        expect(mockElectronAPI.cliAuth.revokeAuthorization).toHaveBeenCalledWith(
          '/Users/drew/projects/myapp'
        );
      });
    });

    it('should not revoke key when cancel is clicked', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /^Revoke$/ }));

      await waitFor(() => {
        expect(screen.getByText(/Are you sure you want to revoke/)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

      expect(mockElectronAPI.cliAuth.revokeAuthorization).not.toHaveBeenCalled();
    });

    it('should reload list after revoking', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([sampleAuth]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByText('/Users/drew/projects/myapp')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /^Revoke$/ }));

      await waitFor(() => {
        expect(screen.getByText(/Are you sure you want to revoke/)).toBeInTheDocument();
      });

      const revokeButtons = screen.getAllByRole('button', { name: /^Revoke$/ });
      fireEvent.click(revokeButtons[revokeButtons.length - 1]!);

      await waitFor(() => {
        expect(mockElectronAPI.cliAuth.listAuthorizations).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('Revoke All', () => {
    it('should show Revoke All button when keys exist', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([
        sampleAuth,
        sampleAuthAllAccess,
      ]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Revoke All/i })).toBeInTheDocument();
      });
    });

    it('should not show Revoke All when no keys exist', async () => {
      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(mockElectronAPI.cliAuth.listAuthorizations).toHaveBeenCalled();
      });

      expect(screen.queryByRole('button', { name: /Revoke All/i })).not.toBeInTheDocument();
    });

    it('should show confirmation dialog for Revoke All', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([
        sampleAuth,
        sampleAuthAllAccess,
      ]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Revoke All/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Revoke All/i }));

      await waitFor(() => {
        expect(screen.getByText(/revoke all 2 CLI authorization/)).toBeInTheDocument();
      });
    });

    it('should revoke all keys after confirmation', async () => {
      mockElectronAPI.cliAuth.listAuthorizations.mockResolvedValue([
        sampleAuth,
        sampleAuthAllAccess,
      ]);

      render(<CLIAuthSettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Revoke All/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Revoke All/i }));

      await waitFor(() => {
        expect(screen.getByText(/revoke all 2 CLI authorization/)).toBeInTheDocument();
      });

      // Confirm
      fireEvent.click(screen.getByRole('button', { name: /^Revoke All$/i }));

      await waitFor(() => {
        expect(mockElectronAPI.cliAuth.revokeAuthorization).toHaveBeenCalledWith(
          '/Users/drew/projects/myapp'
        );
        expect(mockElectronAPI.cliAuth.revokeAuthorization).toHaveBeenCalledWith(
          '/Users/drew/projects/fullaccess'
        );
      });
    });
  });
});
