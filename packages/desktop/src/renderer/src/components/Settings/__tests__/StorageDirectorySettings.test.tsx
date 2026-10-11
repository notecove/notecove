/**
 * Storage Directory Settings Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StorageDirectorySettings } from '../StorageDirectorySettings';

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn(),
    create: jest.fn(),
    createNew: jest.fn(),
    createEncrypted: jest.fn(),
    setActive: jest.fn(),
    getActive: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    selectPath: jest.fn(),
    checkExistingSd: jest.fn().mockResolvedValue(false),
    getCloudStoragePaths: jest.fn().mockResolvedValue({}),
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

    it('creates it encrypted, then shows the recovery key before closing', async () => {
      mockElectronAPI.sd.createEncrypted.mockResolvedValue({ sdId: 'n', recoveryKey: 'AAAA-BBBB' });
      await openAdd();
      fireEvent.click(screen.getByLabelText(/encrypt this storage space/i));
      fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
      fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
        target: { value: 'correct horse' },
      });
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
      clickAdd();
      expect(await screen.findByText(/not empty/i)).toBeInTheDocument();
      expect(screen.getByText('Add Storage Space')).toBeInTheDocument();
    });
  });
});
