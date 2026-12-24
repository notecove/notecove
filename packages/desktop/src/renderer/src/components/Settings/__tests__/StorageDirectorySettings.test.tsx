/**
 * Storage Directory Settings Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StorageDirectorySettings } from '../StorageDirectorySettings';
import { ENCRYPTION_BETA_WARNING, ENCRYPTION_BETA_ACK_LABEL } from '@notecove/shared';

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn(),
    create: jest.fn(),
    createNew: jest.fn(),
    createEncrypted: jest.fn(),
    inspectPath: jest
      .fn()
      .mockResolvedValue({ isSd: false, encrypted: false, sdId: null, keysPresent: false }),
    attachEncrypted: jest.fn(),
    setActive: jest.fn(),
    getActive: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    selectPath: jest.fn(),
    checkExistingSd: jest.fn().mockResolvedValue(false),
    getCloudStoragePaths: jest.fn().mockResolvedValue({}),
    encryption: { details: jest.fn() },
    listPendingDeletions: jest.fn().mockResolvedValue([]),
    getDefaultBackupLocation: jest.fn().mockResolvedValue('/mock/downloads'),
    deletePendingSdNow: jest.fn(),
    dismissPendingDeletion: jest.fn(),
    verifyOrphanSd: jest.fn(),
    deleteOrphanSdNow: jest.fn(),
  },
  user: {
    getCurrentProfile: jest.fn().mockResolvedValue({
      profileId: 'test-profile-id',
      username: 'Test User',
      handle: '@testuser',
    }),
    onProfileChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  sync: {
    getStatus: jest.fn().mockResolvedValue({ pendingCount: 0, isSyncing: false, perSd: [] }),
    onStatusChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
};

// Set up window.electronAPI before tests
beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
});

describe('StorageDirectorySettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockElectronAPI.sd.getCloudStoragePaths.mockResolvedValue({});
    mockElectronAPI.sd.checkExistingSd.mockResolvedValue(false);
    mockElectronAPI.sd.inspectPath.mockResolvedValue({
      isSd: false,
      encrypted: false,
      sdId: null,
      keysPresent: false,
    });
    mockElectronAPI.sd.listPendingDeletions.mockResolvedValue([]);
    mockElectronAPI.sd.getDefaultBackupLocation.mockResolvedValue('/mock/downloads');
    mockElectronAPI.sync.getStatus.mockResolvedValue({
      pendingCount: 0,
      isSyncing: false,
      perSd: [],
    });
  });

  it('should load and display SDs on mount', async () => {
    const mockSds = [
      {
        id: 'sd1',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: true,
      },
      {
        id: 'sd2',
        name: 'Personal',
        path: '/path/to/personal',
        created: Date.now(),
        isActive: false,
      },
    ];

    mockElectronAPI.sd.list.mockResolvedValue(mockSds);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
      expect(screen.getByText('/path/to/work')).toBeInTheDocument();
      expect(screen.getByText('/path/to/personal')).toBeInTheDocument();
    });

    expect(mockElectronAPI.sd.list).toHaveBeenCalled();
  });

  it('should show active indicator for active SD', async () => {
    const mockSds = [
      {
        id: 'sd1',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: true,
      },
    ];

    mockElectronAPI.sd.list.mockResolvedValue(mockSds);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Active')).toBeInTheDocument();
    });
  });

  it('should show "Set Active" button for inactive SD', async () => {
    const mockSds = [
      {
        id: 'sd1',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: true,
      },
      {
        id: 'sd2',
        name: 'Personal',
        path: '/path/to/personal',
        created: Date.now(),
        isActive: false,
      },
    ];

    mockElectronAPI.sd.list.mockResolvedValue(mockSds);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Set Active')).toBeInTheDocument();
    });
  });

  it('should open add SD dialog when Add Space button is clicked', async () => {
    mockElectronAPI.sd.list.mockResolvedValue([]);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Add Space')).toBeInTheDocument();
    });

    const addButton = screen.getByText('Add Space');
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
      expect(screen.getByLabelText('Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Location')).toBeInTheDocument();
    });
  });

  it('should create SD via createNew when Add button is clicked with valid inputs', async () => {
    mockElectronAPI.sd.list.mockResolvedValue([]);
    mockElectronAPI.sd.createNew.mockResolvedValue('new-sd-id');

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Add Space')).toBeInTheDocument();
    });

    // Open add dialog
    const addButton = screen.getByText('Add Space');
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
    });

    // Fill in form
    const nameInput = screen.getByLabelText('Name');
    const locationInput = screen.getByLabelText('Location');

    fireEvent.change(nameInput, { target: { value: 'Work' } });
    fireEvent.change(locationInput, { target: { value: '/path/to' } });

    // Mock the list to return the new SD after creation
    mockElectronAPI.sd.list.mockResolvedValue([
      {
        id: 'new-sd-id',
        name: 'Work',
        path: '/path/to/Work',
        created: Date.now(),
        isActive: true,
      },
    ]);

    // Click Add button
    const addButtons = screen.getAllByRole('button', { name: /add/i });
    const dialogAddButton = addButtons[addButtons.length - 1];
    if (dialogAddButton) {
      fireEvent.click(dialogAddButton);
    }

    await waitFor(() => {
      expect(mockElectronAPI.sd.createNew).toHaveBeenCalledWith('Work', '/path/to');
    });

    // Dialog should close
    await waitFor(() => {
      expect(screen.queryByText('Add Storage Space')).not.toBeInTheDocument();
    });
  });

  it('should show error when trying to add SD without name', async () => {
    mockElectronAPI.sd.list.mockResolvedValue([]);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Add Space')).toBeInTheDocument();
    });

    // Open add dialog
    const addButton = screen.getByText('Add Space');
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
    });

    // Try to add without filling form
    const addButtons = screen.getAllByRole('button', { name: /add/i });
    const dialogAddButton = addButtons[addButtons.length - 1];
    if (dialogAddButton) {
      fireEvent.click(dialogAddButton);
    }

    await waitFor(() => {
      expect(screen.getByText('Name and location are required')).toBeInTheDocument();
    });

    expect(mockElectronAPI.sd.createNew).not.toHaveBeenCalled();
  });

  it('should call setActive when Set Active button is clicked', async () => {
    const mockSds = [
      {
        id: 'sd1',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: true,
      },
      {
        id: 'sd2',
        name: 'Personal',
        path: '/path/to/personal',
        created: Date.now(),
        isActive: false,
      },
    ];

    mockElectronAPI.sd.list.mockResolvedValue(mockSds);
    mockElectronAPI.sd.setActive.mockResolvedValue(undefined);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Set Active')).toBeInTheDocument();
    });

    const setActiveButton = screen.getByText('Set Active');
    fireEvent.click(setActiveButton);

    await waitFor(() => {
      expect(mockElectronAPI.sd.setActive).toHaveBeenCalledWith('sd2');
    });
  });

  it('should show message when no SDs exist', async () => {
    mockElectronAPI.sd.list.mockResolvedValue([]);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText(/No Storage Directories configured/i)).toBeInTheDocument();
    });
  });

  it('should disable delete button when only one SD exists', async () => {
    const mockSds = [
      {
        id: 'sd1',
        name: 'Default',
        path: '/path/to/default',
        created: Date.now(),
        isActive: true,
      },
    ];

    mockElectronAPI.sd.list.mockResolvedValue(mockSds);

    render(<StorageDirectorySettings />);

    await waitFor(() => {
      expect(screen.getByText('Default')).toBeInTheDocument();
    });

    const deleteButton = screen.getByRole('button', { name: /delete/i });
    expect(deleteButton).toBeDisabled();
  });

  it('should show loading state initially', () => {
    mockElectronAPI.sd.list.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve([]);
          }, 1000)
        )
    );

    render(<StorageDirectorySettings />);

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  describe('encryption', () => {
    const sds = [
      { id: 'p', name: 'Plain', path: '/p', created: 1, isActive: true },
      { id: 'e', name: 'Secret', path: '/e', created: 1, isActive: false, encrypted: true },
    ];

    beforeEach(() => {
      mockElectronAPI.sd.list.mockResolvedValue(sds);
    });

    it('marks encrypted storage spaces', async () => {
      render(<StorageDirectorySettings />);
      await screen.findByText('Secret');
      expect(screen.getAllByText('Encrypted')).toHaveLength(1);
    });

    it('offers Encrypt for a plaintext space and opens the dialog', async () => {
      render(<StorageDirectorySettings />);
      fireEvent.contextMenu(await screen.findByText('Plain'));
      fireEvent.click(await screen.findByRole('menuitem', { name: /^encrypt/i }));
      expect(await screen.findByText('Encrypt storage space')).toBeInTheDocument();
    });

    it('offers Decrypt for an encrypted space', async () => {
      render(<StorageDirectorySettings />);
      fireEvent.contextMenu(await screen.findByText('Secret'));
      fireEvent.click(await screen.findByRole('menuitem', { name: /^decrypt/i }));
      expect(await screen.findByText('Decrypt storage space')).toBeInTheDocument();
    });

    it('offers Encryption settings only for an encrypted space', async () => {
      mockElectronAPI.sd.encryption.details.mockResolvedValue({
        sdId: 'e',
        name: 'Secret',
        locked: false,
        mode: 'password',
        passwordlessAvailable: true,
        slots: [],
      });
      render(<StorageDirectorySettings />);
      fireEvent.contextMenu(await screen.findByText('Plain'));
      await screen.findByRole('menuitem', { name: /^encrypt/i });
      expect(screen.queryByRole('menuitem', { name: /encryption settings/i })).toBeNull();
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

      fireEvent.contextMenu(await screen.findByText('Secret'));
      fireEvent.click(await screen.findByRole('menuitem', { name: /encryption settings/i }));
      expect(await screen.findByText(/Encryption — Secret/)).toBeInTheDocument();
    });
  });

  describe('encrypted storage space', () => {
    const openAdd = async () => {
      mockElectronAPI.sd.list.mockResolvedValue([]);
      render(<StorageDirectorySettings />);
      fireEvent.click(await screen.findByText('Add Space'));
      await screen.findByText('Add Storage Space');
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Vault' } });
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: '/path/to' } });
    };
    const clickAdd = () => {
      const buttons = screen.getAllByRole('button', { name: /^add$/i });
      fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    };

    it('shows no passphrase fields until encryption is chosen', async () => {
      await openAdd();
      expect(screen.queryByLabelText('Passphrase')).toBeNull();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      expect(screen.getByLabelText('Passphrase')).toBeInTheDocument();
    });

    it('blocks Add until the passphrase is valid', async () => {
      await openAdd();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      clickAdd();
      expect(mockElectronAPI.sd.createEncrypted).not.toHaveBeenCalled();
      expect(mockElectronAPI.sd.createNew).not.toHaveBeenCalled();
    });

    it('disables Add until the beta warning is acknowledged', async () => {
      await openAdd();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
      fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
        target: { value: 'correct horse' },
      });
      const buttons = screen.getAllByRole('button', { name: /^add$/i });
      const add = buttons[buttons.length - 1] as HTMLElement;
      expect(add).toBeDisabled();
      expect(screen.getByText(ENCRYPTION_BETA_WARNING)).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
      expect(add).toBeEnabled();
    });

    it('creates it encrypted, then shows the recovery key before closing', async () => {
      mockElectronAPI.sd.createEncrypted.mockResolvedValue({ sdId: 'n', recoveryKey: 'AAAA-BBBB' });
      await openAdd();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
      fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
        target: { value: 'correct horse' },
      });
      fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
      clickAdd();

      await waitFor(() => {
        expect(mockElectronAPI.sd.createEncrypted).toHaveBeenCalledWith({
          name: 'Vault',
          parentPath: '/path/to',
          passphrase: 'correct horse',
        });
      });
      expect(mockElectronAPI.sd.createNew).not.toHaveBeenCalled();
      expect(await screen.findByText(/will not be shown again/i)).toBeInTheDocument();

      const done = screen.getByRole('button', { name: 'Done' });
      expect(done).toBeDisabled();
      fireEvent.click(screen.getByLabelText('I have saved the recovery key'));
      fireEvent.click(done);
      await waitFor(() => {
        expect(screen.queryByText('Add Storage Space')).not.toBeInTheDocument();
      });
    });

    it('shows the error and stays on the form when creation fails', async () => {
      mockElectronAPI.sd.createEncrypted.mockRejectedValue(
        new Error('The new location is not empty')
      );
      await openAdd();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
      fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
        target: { value: 'correct horse' },
      });
      fireEvent.click(screen.getByLabelText(ENCRYPTION_BETA_ACK_LABEL));
      clickAdd();
      expect(await screen.findByText(/not empty/i)).toBeInTheDocument();
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
    });
  });

  describe('attaching an existing encrypted storage space', () => {
    const encryptedInfo = (over = {}) => ({
      isSd: true,
      encrypted: true,
      sdId: 'sdX',
      keysPresent: true,
      ...over,
    });
    const openAdd = async (info = encryptedInfo()) => {
      mockElectronAPI.sd.list.mockResolvedValue([]);
      mockElectronAPI.sd.checkExistingSd.mockResolvedValue(true);
      mockElectronAPI.sd.inspectPath.mockResolvedValue(info);
      render(<StorageDirectorySettings />);
      fireEvent.click(await screen.findByText('Add Space'));
      await screen.findByText('Add Storage Space');
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Shared' } });
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: '/path/to/enc' } });
    };
    const clickAdd = () => {
      const buttons = screen.getAllByRole('button', { name: /^add$/i });
      fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    };

    it('ignores a slow lookup for a location the user has since changed', async () => {
      const resolvers: ((v: unknown) => void)[] = [];
      mockElectronAPI.sd.list.mockResolvedValue([]);
      mockElectronAPI.sd.checkExistingSd.mockResolvedValue(true);
      mockElectronAPI.sd.inspectPath.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          })
      );
      render(<StorageDirectorySettings />);
      fireEvent.click(await screen.findByText('Add Space'));
      await screen.findByText('Add Storage Space');
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: '/enc' } });
      await waitFor(() => {
        expect(resolvers).toHaveLength(1);
      });
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: '/plain' } });
      await waitFor(() => {
        expect(resolvers).toHaveLength(2);
      });

      // Newer (plain) answers first, then the stale encrypted answer arrives
      resolvers[1]?.({ isSd: true, encrypted: false, sdId: 'b', keysPresent: false });
      resolvers[0]?.(encryptedInfo());
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument();
    });

    it('asks for the passphrase and attaches with it', async () => {
      mockElectronAPI.sd.attachEncrypted.mockResolvedValue({
        status: 'attached',
        sdId: 'sdX',
        keyId: 'k',
        mode: 'passwordless',
      });
      await openAdd();
      const field = await screen.findByLabelText('Passphrase');
      fireEvent.change(field, { target: { value: 'correct horse' } });
      clickAdd();
      await waitFor(() => {
        expect(mockElectronAPI.sd.attachEncrypted).toHaveBeenCalledWith({
          name: 'Shared',
          path: '/path/to/enc',
          secret: { passphrase: 'correct horse' },
        });
      });
      expect(mockElectronAPI.sd.create).not.toHaveBeenCalled();
      expect(mockElectronAPI.sd.createNew).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(screen.queryByText('Add Storage Space')).not.toBeInTheDocument();
      });
    });

    it('can use the recovery key instead', async () => {
      mockElectronAPI.sd.attachEncrypted.mockResolvedValue({
        status: 'attached',
        sdId: 'sdX',
        keyId: 'k',
        mode: 'passwordless',
      });
      await openAdd();
      fireEvent.click(await screen.findByLabelText('Use the recovery key instead'));
      fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'AAAA-BBBB' } });
      clickAdd();
      await waitFor(() => {
        expect(mockElectronAPI.sd.attachEncrypted).toHaveBeenCalledWith(
          expect.objectContaining({ secret: { recoveryKey: 'AAAA-BBBB' } })
        );
      });
    });

    it('sends password mode and the local password', async () => {
      mockElectronAPI.sd.attachEncrypted.mockResolvedValue({
        status: 'attached',
        sdId: 'sdX',
        keyId: 'k',
        mode: 'password',
      });
      await openAdd();
      fireEvent.change(await screen.findByLabelText('Passphrase'), {
        target: { value: 'correct horse' },
      });
      fireEvent.click(screen.getByLabelText(/ask for a password/i));
      fireEvent.change(screen.getByLabelText('Local password'), { target: { value: 'lp' } });
      clickAdd();
      await waitFor(() => {
        expect(mockElectronAPI.sd.attachEncrypted).toHaveBeenCalledWith({
          name: 'Shared',
          path: '/path/to/enc',
          secret: { passphrase: 'correct horse' },
          mode: 'password',
          localPassword: 'lp',
        });
      });
    });

    it('keeps the form open and says so on a wrong passphrase', async () => {
      mockElectronAPI.sd.attachEncrypted.mockResolvedValue({ status: 'wrong-secret' });
      await openAdd();
      fireEvent.change(await screen.findByLabelText('Passphrase'), {
        target: { value: 'nope nope nope' },
      });
      clickAdd();
      expect(await screen.findByText(/wrong passphrase/i)).toBeInTheDocument();
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
    });

    it('explains when the keys have not synced yet', async () => {
      await openAdd(encryptedInfo({ keysPresent: false }));
      expect(await screen.findByText(/keys are still syncing/i)).toBeInTheDocument();
      clickAdd();
      expect(mockElectronAPI.sd.attachEncrypted).not.toHaveBeenCalled();
    });

    it('does not ask for a secret for a plain existing space', async () => {
      mockElectronAPI.sd.createNew.mockResolvedValue('id');
      await openAdd({ isSd: true, encrypted: false, sdId: 'p', keysPresent: false });
      await waitFor(() => {
        expect(mockElectronAPI.sd.inspectPath).toHaveBeenCalled();
      });
      expect(screen.queryByLabelText('Passphrase')).toBeNull();
    });
  });

  describe('suggested encrypted copy (GH #42)', () => {
    it('opens the add dialog prefilled with the suggested folder and asks for the passphrase', async () => {
      mockElectronAPI.sd.list.mockResolvedValue([]);
      mockElectronAPI.sd.checkExistingSd.mockResolvedValue(true);
      mockElectronAPI.sd.inspectPath.mockResolvedValue({
        isSd: true,
        encrypted: true,
        sdId: 'enc1',
        keysPresent: true,
      });

      render(
        <StorageDirectorySettings
          attachSuggestion={{ name: 'Work (encrypted)', path: '/vol/Work (encrypted)' }}
        />
      );

      expect(await screen.findByDisplayValue('/vol/Work (encrypted)')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Work (encrypted)')).toBeInTheDocument();
      expect(await screen.findByText(/Enter its passphrase to add it/)).toBeInTheDocument();
    });

    it('stays closed without a suggestion', async () => {
      mockElectronAPI.sd.list.mockResolvedValue([]);
      render(<StorageDirectorySettings />);
      await waitFor(() => {
        expect(mockElectronAPI.sd.list).toHaveBeenCalled();
      });
      expect(screen.queryByDisplayValue('/vol/Work (encrypted)')).not.toBeInTheDocument();
    });
  });

  describe('retroactive orphan cleanup (GH #59)', () => {
    const openOrphanCleanup = async (): Promise<void> => {
      mockElectronAPI.sd.list.mockResolvedValue([]);
      render(<StorageDirectorySettings />);
      fireEvent.click(
        await screen.findByRole('button', {
          name: /clean up an old unencrypted storage directory/i,
        })
      );
    };

    it('opens the native picker for the orphaned folder when clicked', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValue(null);
      await openOrphanCleanup();
      await waitFor(() => {
        expect(mockElectronAPI.sd.selectPath).toHaveBeenCalledWith();
      });
    });

    it('does nothing further when the orphan-folder picker is canceled', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValue(null);
      await openOrphanCleanup();
      await waitFor(() => {
        expect(mockElectronAPI.sd.selectPath).toHaveBeenCalledTimes(1);
      });
      expect(mockElectronAPI.sd.verifyOrphanSd).not.toHaveBeenCalled();
    });

    it('verifies the picked folder and shows a warning on success', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: true,
        targetCaughtUp: true,
      });
      await openOrphanCleanup();

      await waitFor(() => {
        expect(mockElectronAPI.sd.verifyOrphanSd).toHaveBeenCalledWith('/old/orphan-sd');
      });
      expect(await screen.findByText(/deleting it is optional/i)).toBeInTheDocument();
    });

    it('shows the verification error and lets the user dismiss it', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockRejectedValue(new Error('no MIGRATED_TO marker found'));
      await openOrphanCleanup();

      expect(await screen.findByText(/no migrated_to marker found/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /done|close/i }));
      await waitFor(() => {
        expect(screen.queryByText(/no migrated_to marker found/i)).not.toBeInTheDocument();
      });
    });

    it('disables deletion while the target SD is registered but not caught up', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: true,
        targetCaughtUp: false,
      });
      await openOrphanCleanup();

      await screen.findByText(/deleting it is optional/i);
      expect(screen.getByRole('button', { name: /delete old copy/i })).toBeDisabled();
    });

    it('picks a backup destination and backs up + deletes on confirmation', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: true,
        targetCaughtUp: true,
      });
      mockElectronAPI.sd.getDefaultBackupLocation.mockResolvedValue('/mock/downloads');
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/dest/parent');
      mockElectronAPI.sd.deleteOrphanSdNow.mockResolvedValue({ status: 'deleted' });
      await openOrphanCleanup();

      fireEvent.click(await screen.findByRole('button', { name: /delete old copy/i }));

      await waitFor(() => {
        expect(mockElectronAPI.sd.getDefaultBackupLocation).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(mockElectronAPI.sd.selectPath).toHaveBeenLastCalledWith('/mock/downloads');
      });
      await waitFor(() => {
        expect(mockElectronAPI.sd.deleteOrphanSdNow).toHaveBeenCalledWith(
          '/old/orphan-sd',
          '/dest/parent'
        );
      });
      expect(await screen.findByText(/backed up and removed/i)).toBeInTheDocument();
    });

    it('stays on the warning screen when the backup-destination picker is canceled', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: true,
        targetCaughtUp: true,
      });
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce(null);
      await openOrphanCleanup();

      fireEvent.click(await screen.findByRole('button', { name: /delete old copy/i }));

      await waitFor(() => {
        expect(mockElectronAPI.sd.selectPath).toHaveBeenCalledTimes(2);
      });
      expect(mockElectronAPI.sd.deleteOrphanSdNow).not.toHaveBeenCalled();
      expect(screen.getByText(/deleting it is optional/i)).toBeInTheDocument();
    });

    it('shows an error if resolving the default backup location fails', async () => {
      mockElectronAPI.sd.selectPath.mockResolvedValueOnce('/old/orphan-sd');
      mockElectronAPI.sd.verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: true,
        targetCaughtUp: true,
      });
      mockElectronAPI.sd.getDefaultBackupLocation.mockRejectedValue(new Error('disk unavailable'));
      await openOrphanCleanup();

      fireEvent.click(await screen.findByRole('button', { name: /delete old copy/i }));

      expect(await screen.findByText(/disk unavailable/i)).toBeInTheDocument();
      expect(mockElectronAPI.sd.deleteOrphanSdNow).not.toHaveBeenCalled();
    });
  });
});
