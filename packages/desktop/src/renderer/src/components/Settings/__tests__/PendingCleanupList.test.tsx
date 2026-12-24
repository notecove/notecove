/**
 * PendingCleanupList: the "come back later" entry point for deleting a storage space's old,
 * pre-conversion copy after declining the immediate offer in ConvertStorageDialog.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PendingCleanupList } from '../PendingCleanupList';

const record = {
  sdId: 'old-a',
  path: '/p/work',
  name: 'Work',
  wasEncrypted: false,
  newSdId: 'new-n',
  recordedAt: new Date('2026-01-15T12:00:00Z').getTime(),
};

const api = {
  sd: {
    listPendingDeletions: jest.fn(),
    getDefaultBackupLocation: jest.fn(),
    selectPath: jest.fn(),
    deletePendingSdNow: jest.fn(),
    dismissPendingDeletion: jest.fn(),
  },
  sync: {
    getStatus: jest.fn(),
    onStatusChanged: jest.fn(() => () => undefined),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = api;
});

beforeEach(() => {
  jest.clearAllMocks();
  api.sd.listPendingDeletions.mockResolvedValue([record]);
  api.sd.getDefaultBackupLocation.mockResolvedValue('/mock/downloads');
  api.sd.selectPath.mockResolvedValue('/dest/parent');
  api.sd.deletePendingSdNow.mockResolvedValue({ status: 'deleted' });
  api.sd.dismissPendingDeletion.mockResolvedValue(undefined);
  api.sync.getStatus.mockResolvedValue({
    pendingCount: 0,
    isSyncing: false,
    perSd: [
      {
        sdId: 'new-n',
        sdName: 'Work',
        pendingCount: 0,
        pendingNoteIds: [],
        initialSyncComplete: true,
      },
    ],
  });
  api.sync.onStatusChanged.mockReturnValue(() => undefined);
});

const waitForDeleteNowEnabled = async (): Promise<void> => {
  await waitFor(() => expect(screen.getByRole('button', { name: /delete now/i })).toBeEnabled());
};

describe('PendingCleanupList', () => {
  it('renders each pending record with name, path, and date', async () => {
    render(<PendingCleanupList />);

    expect(await screen.findByText('Work')).toBeInTheDocument();
    expect(screen.getByText('/p/work')).toBeInTheDocument();
    expect(screen.getByText(new Date(record.recordedAt).toLocaleDateString())).toBeInTheDocument();
  });

  it('renders nothing when there are no pending records', async () => {
    api.sd.listPendingDeletions.mockResolvedValue([]);

    const { container } = render(<PendingCleanupList />);

    await waitFor(() => expect(api.sd.listPendingDeletions).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('Delete Now opens the folder picker pre-filled with the default location and removes the record once deleted', async () => {
    render(<PendingCleanupList />);
    await screen.findByText('Work');
    await waitForDeleteNowEnabled();

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await waitFor(() => expect(api.sd.getDefaultBackupLocation).toHaveBeenCalled());
    await waitFor(() => expect(api.sd.selectPath).toHaveBeenCalledWith('/mock/downloads'));
    await waitFor(() =>
      expect(api.sd.deletePendingSdNow).toHaveBeenCalledWith('old-a', '/dest/parent')
    );
    await waitFor(() => expect(screen.queryByText('Work')).not.toBeInTheDocument());
  });

  it('canceling the picker leaves the record in place', async () => {
    api.sd.selectPath.mockResolvedValueOnce(null);
    render(<PendingCleanupList />);
    await screen.findByText('Work');
    await waitForDeleteNowEnabled();

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await waitFor(() => expect(api.sd.selectPath).toHaveBeenCalledWith('/mock/downloads'));
    expect(api.sd.deletePendingSdNow).not.toHaveBeenCalled();
    expect(screen.getByText('Work')).toBeInTheDocument();
  });

  it('Dismiss removes the record without deleting', async () => {
    render(<PendingCleanupList />);
    await screen.findByText('Work');

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));

    await waitFor(() => expect(api.sd.dismissPendingDeletion).toHaveBeenCalledWith('old-a'));
    expect(api.sd.deletePendingSdNow).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Work')).not.toBeInTheDocument());
  });

  it('disables Delete Now with an explanatory message until the new storage space has fully synced', async () => {
    api.sync.getStatus.mockResolvedValue({
      pendingCount: 3,
      isSyncing: true,
      perSd: [
        {
          sdId: 'new-n',
          sdName: 'Work',
          pendingCount: 3,
          pendingNoteIds: ['x'],
          initialSyncComplete: true,
        },
      ],
    });
    render(<PendingCleanupList />);
    await screen.findByText('Work');

    await screen.findByText(/fully synced/i);
    expect(screen.getByRole('button', { name: /delete now/i })).toBeDisabled();
  });

  it('disables Delete Now when pendingCount is 0 but the initial sync pass has not completed yet', async () => {
    api.sync.getStatus.mockResolvedValue({
      pendingCount: 0,
      isSyncing: false,
      perSd: [
        {
          sdId: 'new-n',
          sdName: 'Work',
          pendingCount: 0,
          pendingNoteIds: [],
          initialSyncComplete: false,
        },
      ],
    });
    render(<PendingCleanupList />);
    await screen.findByText('Work');

    await screen.findByText(/fully synced/i);
    expect(screen.getByRole('button', { name: /delete now/i })).toBeDisabled();
  });

  it('shows an explanation and lets the user dismiss when delete-now reports already-gone', async () => {
    api.sd.deletePendingSdNow.mockResolvedValue({ status: 'already-gone' });
    render(<PendingCleanupList />);
    await screen.findByText('Work');
    await waitForDeleteNowEnabled();

    fireEvent.click(screen.getByRole('button', { name: /delete now/i }));

    await screen.findByText(/already gone/i);
    expect(screen.getByText('Work')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    await waitFor(() => expect(api.sd.dismissPendingDeletion).toHaveBeenCalledWith('old-a'));
  });
});
