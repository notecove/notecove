/**
 * Recovery Settings Tests
 *
 * Tests for the backup management UI in RecoverySettings component.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RecoverySettings } from '../RecoverySettings';

// Mock window.electronAPI
const mockElectronAPI = {
  backup: {
    listBackups: jest.fn().mockResolvedValue([]),
    createManualBackup: jest.fn().mockResolvedValue(undefined),
    restoreFromBackup: jest.fn().mockResolvedValue(undefined),
    restoreFromCustomPath: jest.fn().mockResolvedValue(undefined),
    deleteBackup: jest.fn().mockResolvedValue(undefined),
  },
  sd: {
    list: jest.fn().mockResolvedValue([]),
    selectPath: jest.fn().mockResolvedValue(null),
  },
};

// Set up window.electronAPI before tests
beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
  // Suppress window.confirm in tests
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});

afterAll(() => {
  jest.restoreAllMocks();
});

const sampleBackup = {
  backupId: 'backup-1',
  sdUuid: 'sd-uuid-1',
  sdName: 'My Notes',
  timestamp: 1700000000000,
  noteCount: 42,
  folderCount: 5,
  sizeBytes: 1048576, // 1 MB
  isPacked: false,
  description: 'Before major update',
  backupPath: '/path/to/backup',
};

const samplePackedBackup = {
  backupId: 'backup-2',
  sdUuid: 'sd-uuid-1',
  sdName: 'My Notes',
  timestamp: 1700100000000,
  noteCount: 50,
  folderCount: 6,
  sizeBytes: 524288, // 512 KB
  isPacked: true,
  description: undefined,
  backupPath: '/path/to/packed-backup',
};

const sampleStorageDirs = [
  { id: 'sd-1', name: 'My Notes', path: '/path/to/notes' },
  { id: 'sd-2', name: 'Work Notes', path: '/path/to/work' },
];

describe('RecoverySettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockElectronAPI.backup.listBackups.mockResolvedValue([]);
    mockElectronAPI.sd.list.mockResolvedValue([]);
  });

  describe('Initial Rendering', () => {
    it('should display the heading', async () => {
      render(<RecoverySettings />);

      expect(screen.getByText('Backups & Recovery')).toBeInTheDocument();

      // Wait for async loads to complete
      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalled();
      });
    });

    it('should load backups and storage dirs on mount', async () => {
      render(<RecoverySettings />);

      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalledTimes(1);
        expect(mockElectronAPI.sd.list).toHaveBeenCalledTimes(1);
      });
    });

    it('should show empty state when no backups exist', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(
          screen.getByText('No backups found. Create your first backup to protect your data.')
        ).toBeInTheDocument();
      });
    });

    it('should show backup count', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup, samplePackedBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('Available Backups (2)')).toBeInTheDocument();
      });
    });
  });

  describe('Backup Table Display', () => {
    it('should display backup details in the table', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
        expect(screen.getByText('42')).toBeInTheDocument();
        expect(screen.getByText('1.0 MB')).toBeInTheDocument();
        expect(screen.getByText('Before major update')).toBeInTheDocument();
      });
    });

    it('should show "Packed" chip for packed backups', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([samplePackedBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('Packed')).toBeInTheDocument();
      });
    });

    it('should show "No description" for backups without description', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([samplePackedBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('No description')).toBeInTheDocument();
      });
    });

    it('should display multiple backups', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup, samplePackedBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('Available Backups (2)')).toBeInTheDocument();
        expect(screen.getByText('Before major update')).toBeInTheDocument();
        expect(screen.getByText('512.0 KB')).toBeInTheDocument();
      });
    });
  });

  describe('Create Backup', () => {
    it('should disable Create Backup button when no storage dirs exist', async () => {
      mockElectronAPI.sd.list.mockResolvedValue([]);

      render(<RecoverySettings />);

      await waitFor(() => {
        const createButton = screen.getByRole('button', { name: /Create Backup/i });
        expect(createButton).toBeDisabled();
      });
    });

    it('should open create backup dialog', async () => {
      mockElectronAPI.sd.list.mockResolvedValue(sampleStorageDirs);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Create Backup/i })).not.toBeDisabled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Create Backup/i }));

      await waitFor(() => {
        expect(screen.getByText('Create Backup', { selector: 'h2' })).toBeInTheDocument();
        expect(screen.getByLabelText(/Description/i)).toBeInTheDocument();
      });
    });

    it('should create backup successfully', async () => {
      mockElectronAPI.sd.list.mockResolvedValue(sampleStorageDirs);
      mockElectronAPI.backup.createManualBackup.mockResolvedValue(undefined);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Create Backup/i })).not.toBeDisabled();
      });

      // Open dialog
      fireEvent.click(screen.getByRole('button', { name: /Create Backup/i }));

      await waitFor(() => {
        expect(screen.getByText('Create Backup', { selector: 'h2' })).toBeInTheDocument();
      });

      // Click create - the first SD should already be selected
      const dialogCreateButton = screen.getAllByRole('button', { name: /Create Backup/i });
      // The dialog's create button is the one inside the dialog (last one)
      fireEvent.click(dialogCreateButton[dialogCreateButton.length - 1]!);

      await waitFor(() => {
        expect(mockElectronAPI.backup.createManualBackup).toHaveBeenCalledWith(
          'sd-1',
          false,
          undefined,
          undefined
        );
        // Should reload backups after creation
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalledTimes(2);
      });
    });

    it('should show error when backup creation fails', async () => {
      mockElectronAPI.sd.list.mockResolvedValue(sampleStorageDirs);
      mockElectronAPI.backup.createManualBackup.mockRejectedValue(
        new Error('Disk space insufficient')
      );

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Create Backup/i })).not.toBeDisabled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Create Backup/i }));

      await waitFor(() => {
        expect(screen.getByText('Create Backup', { selector: 'h2' })).toBeInTheDocument();
      });

      const dialogCreateButton = screen.getAllByRole('button', { name: /Create Backup/i });
      fireEvent.click(dialogCreateButton[dialogCreateButton.length - 1]!);

      await waitFor(() => {
        expect(screen.getByText('Disk space insufficient')).toBeInTheDocument();
      });
    });
  });

  describe('Restore Backup', () => {
    it('should open restore dialog when restore icon is clicked', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      const restoreButton = screen.getByTitle('Restore');
      fireEvent.click(restoreButton);

      await waitFor(() => {
        expect(screen.getByText('Restore Backup')).toBeInTheDocument();
        expect(screen.getByText(/Storage Directory:/)).toBeInTheDocument();
      });
    });

    it('should restore backup successfully', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);
      mockElectronAPI.backup.restoreFromBackup.mockResolvedValue(undefined);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      // Open restore dialog
      fireEvent.click(screen.getByTitle('Restore'));

      await waitFor(() => {
        expect(screen.getByText('Restore Backup')).toBeInTheDocument();
      });

      // Enter restore path
      const pathInput = screen.getByPlaceholderText('/path/to/restore/location');
      fireEvent.change(pathInput, { target: { value: '/restore/here' } });

      // Click restore
      const restoreSubmit = screen.getByRole('button', { name: 'Restore' });
      fireEvent.click(restoreSubmit);

      await waitFor(() => {
        expect(mockElectronAPI.backup.restoreFromBackup).toHaveBeenCalledWith(
          'backup-1',
          '/restore/here',
          true // registerAsNew default
        );
      });
    });

    it('should disable restore button when no path is entered', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTitle('Restore'));

      await waitFor(() => {
        expect(screen.getByText('Restore Backup')).toBeInTheDocument();
      });

      const restoreSubmit = screen.getByRole('button', { name: 'Restore' });
      expect(restoreSubmit).toBeDisabled();
    });

    it('should show error when restore fails', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);
      mockElectronAPI.backup.restoreFromBackup.mockRejectedValue(new Error('Backup corrupted'));

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTitle('Restore'));

      await waitFor(() => {
        expect(screen.getByText('Restore Backup')).toBeInTheDocument();
      });

      const pathInput = screen.getByPlaceholderText('/path/to/restore/location');
      fireEvent.change(pathInput, { target: { value: '/restore/here' } });

      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

      await waitFor(() => {
        expect(screen.getByText('Backup corrupted')).toBeInTheDocument();
      });
    });
  });

  describe('Delete Backup', () => {
    it('should delete backup after confirmation', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTitle('Delete'));

      await waitFor(() => {
        expect(mockElectronAPI.backup.deleteBackup).toHaveBeenCalledWith('backup-1');
        // Should reload backups after deletion
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalledTimes(2);
      });
    });

    it('should not delete backup when confirm is cancelled', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);
      jest.spyOn(window, 'confirm').mockReturnValueOnce(false);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTitle('Delete'));

      expect(mockElectronAPI.backup.deleteBackup).not.toHaveBeenCalled();
    });

    it('should show error when delete fails', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValue([sampleBackup]);
      mockElectronAPI.backup.deleteBackup.mockRejectedValue(new Error('Permission denied'));

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTitle('Delete'));

      await waitFor(() => {
        expect(screen.getByText('Permission denied')).toBeInTheDocument();
      });
    });
  });

  describe('Restore from Custom Location', () => {
    it('should open custom restore dialog', async () => {
      render(<RecoverySettings />);

      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Restore from Custom Location/i }));

      await waitFor(() => {
        expect(
          screen.getByText('Restore from Custom Location', { selector: 'h2' })
        ).toBeInTheDocument();
      });
    });

    it('should disable restore button when paths are empty', async () => {
      render(<RecoverySettings />);

      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Restore from Custom Location/i }));

      await waitFor(() => {
        expect(
          screen.getByText('Restore from Custom Location', { selector: 'h2' })
        ).toBeInTheDocument();
      });

      const restoreButton = screen.getAllByRole('button', { name: 'Restore' });
      // The dialog's restore button
      expect(restoreButton[restoreButton.length - 1]!).toBeDisabled();
    });

    it('should restore from custom location successfully', async () => {
      mockElectronAPI.backup.restoreFromCustomPath.mockResolvedValue(undefined);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Restore from Custom Location/i }));

      await waitFor(() => {
        expect(
          screen.getByText('Restore from Custom Location', { selector: 'h2' })
        ).toBeInTheDocument();
      });

      // Enter backup location
      const backupInput = screen.getByPlaceholderText('/path/to/backup-directory');
      fireEvent.change(backupInput, { target: { value: '/my/backup' } });

      // Enter restore target
      const targetInput = screen.getByPlaceholderText('/path/to/restore/location');
      fireEvent.change(targetInput, { target: { value: '/restore/target' } });

      // Click restore
      const restoreButtons = screen.getAllByRole('button', { name: 'Restore' });
      fireEvent.click(restoreButtons[restoreButtons.length - 1]!);

      await waitFor(() => {
        expect(mockElectronAPI.backup.restoreFromCustomPath).toHaveBeenCalledWith(
          '/my/backup',
          '/restore/target',
          true // registerAsNew default
        );
      });
    });
  });

  describe('Refresh', () => {
    it('should reload backups when refresh button is clicked', async () => {
      mockElectronAPI.backup.listBackups.mockResolvedValueOnce([]);

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(
          screen.getByText('No backups found. Create your first backup to protect your data.')
        ).toBeInTheDocument();
      });

      mockElectronAPI.backup.listBackups.mockResolvedValueOnce([sampleBackup]);

      fireEvent.click(screen.getByRole('button', { name: /Refresh/i }));

      await waitFor(() => {
        expect(mockElectronAPI.backup.listBackups).toHaveBeenCalledTimes(2);
        expect(screen.getByText('My Notes')).toBeInTheDocument();
      });
    });
  });

  describe('Error Handling', () => {
    it('should display error when loading backups fails', async () => {
      mockElectronAPI.backup.listBackups.mockRejectedValue(new Error('Database connection failed'));

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('Database connection failed')).toBeInTheDocument();
      });
    });

    it('should allow dismissing error messages', async () => {
      mockElectronAPI.backup.listBackups.mockRejectedValue(new Error('Database connection failed'));

      render(<RecoverySettings />);

      await waitFor(() => {
        expect(screen.getByText('Database connection failed')).toBeInTheDocument();
      });

      const closeButton = screen.getByRole('button', { name: /close/i });
      fireEvent.click(closeButton);

      await waitFor(() => {
        expect(screen.queryByText('Database connection failed')).not.toBeInTheDocument();
      });
    });
  });
});
