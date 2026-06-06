/**
 * AttachmentSettings Tests
 *
 * Verifies the restart-required hint that appears when the user raises the
 * maximum attachment size above the value the running CLI server was started
 * with (the CLI server's body limit is fixed at startup).
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AttachmentSettings } from '../AttachmentSettings';

interface FileSizeApiMock {
  get: jest.Mock;
  set: jest.Mock;
  getCliServerMaxMB: jest.Mock;
}

function installElectronApi(mock: FileSizeApiMock): void {
  (window as unknown as { electronAPI: unknown }).electronAPI = {
    fileSizeSettings: mock,
  };
}

describe('AttachmentSettings', () => {
  let api: FileSizeApiMock;

  beforeEach(() => {
    api = {
      get: jest.fn().mockResolvedValue({ warnMB: 50, maxMB: 500 }),
      set: jest.fn().mockResolvedValue(undefined),
      getCliServerMaxMB: jest.fn().mockResolvedValue(500),
    };
    installElectronApi(api);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const getMaxInput = (): HTMLInputElement =>
    screen.getAllByRole('spinbutton')[1] as HTMLInputElement;

  it('renders the configured values', async () => {
    render(<AttachmentSettings />);
    await screen.findByText('Attachments');
    expect(getMaxInput().value).toBe('500');
  });

  it('shows a restart hint when maxMB is raised above the active CLI server value', async () => {
    render(<AttachmentSettings />);
    await screen.findByText('Attachments');

    fireEvent.change(getMaxInput(), { target: { value: '600' } });

    await waitFor(() => {
      expect(screen.getByText(/restart/i)).toBeInTheDocument();
    });
  });

  it('does not show a restart hint when maxMB is at or below the active CLI server value', async () => {
    render(<AttachmentSettings />);
    await screen.findByText('Attachments');

    fireEvent.change(getMaxInput(), { target: { value: '400' } });

    await waitFor(() => {
      expect(api.set).toHaveBeenCalled();
    });
    expect(screen.queryByText(/restart/i)).not.toBeInTheDocument();
  });
});
