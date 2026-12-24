import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SdMigratedBanner } from '../SdMigratedBanner';

const mockGetMigratedSds = jest.fn();
const mockOnMigrated = jest.fn();
const mockOnCleared = jest.fn();
const mockUnfreeze = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMigratedSds.mockResolvedValue([]);
  mockOnMigrated.mockReturnValue(jest.fn());
  mockOnCleared.mockReturnValue(jest.fn());
  mockUnfreeze.mockResolvedValue(undefined);
  (window as any).electronAPI = {
    sd: {
      getMigratedSds: mockGetMigratedSds,
      onMigrated: mockOnMigrated,
      onMigrationCleared: mockOnCleared,
      unfreeze: mockUnfreeze,
    },
  };
});
afterEach(() => {
  delete (window as any).electronAPI;
});

const info = (over = {}) => ({
  sdId: 'sd1',
  name: 'Work',
  targetSdId: 'new1',
  direction: 'encrypt',
  ...over,
});

describe('SdMigratedBanner', () => {
  it('renders nothing when no SD was migrated', async () => {
    const { container } = render(<SdMigratedBanner />);
    await waitFor(() => expect(mockGetMigratedSds).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows SDs that were already migrated when the window opened', async () => {
    mockGetMigratedSds.mockResolvedValue([info()]);
    render(<SdMigratedBanner />);
    expect(await screen.findByText(/Work/)).toBeInTheDocument();
    expect(screen.getByText(/encrypted/i)).toBeInTheDocument();
    expect(screen.getByText(/read-only/i)).toBeInTheDocument();
  });

  it('says decrypted for a decrypt migration', async () => {
    mockGetMigratedSds.mockResolvedValue([info({ direction: 'decrypt' })]);
    render(<SdMigratedBanner />);
    expect(await screen.findByText(/decrypted/i)).toBeInTheDocument();
  });

  it('adds a banner when an SD is migrated while running, and removes it when cleared', async () => {
    render(<SdMigratedBanner />);
    await waitFor(() => expect(mockOnMigrated).toHaveBeenCalled());

    await act(() => {
      mockOnMigrated.mock.calls[0][0](info());
      return Promise.resolve();
    });
    expect(await screen.findByText(/Work/)).toBeInTheDocument();

    await act(() => {
      mockOnCleared.mock.calls[0][0]('sd1');
      return Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText(/Work/)).not.toBeInTheDocument());
  });

  it('can be dismissed', async () => {
    mockGetMigratedSds.mockResolvedValue([info()]);
    render(<SdMigratedBanner />);
    fireEvent.click(await screen.findByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText(/Work/)).not.toBeInTheDocument();
  });

  describe('unfreeze', () => {
    it('asks for confirmation, then unfreezes the SD', async () => {
      mockGetMigratedSds.mockResolvedValue([info()]);
      render(<SdMigratedBanner />);
      fireEvent.click(await screen.findByRole('button', { name: /^unfreeze/i }));
      expect(mockUnfreeze).not.toHaveBeenCalled();
      expect(
        screen.getByText(/changes you make here will not appear in the converted copy/i)
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /unfreeze and keep editing/i }));
      await waitFor(() => expect(mockUnfreeze).toHaveBeenCalledWith('sd1'));
    });

    it('does nothing when the confirmation is cancelled', async () => {
      mockGetMigratedSds.mockResolvedValue([info()]);
      render(<SdMigratedBanner />);
      fireEvent.click(await screen.findByRole('button', { name: /^unfreeze/i }));
      fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
      expect(mockUnfreeze).not.toHaveBeenCalled();
    });

    it('shows the error when unfreezing fails', async () => {
      mockUnfreeze.mockRejectedValue(new Error('disk is read-only'));
      mockGetMigratedSds.mockResolvedValue([info()]);
      render(<SdMigratedBanner />);
      fireEvent.click(await screen.findByRole('button', { name: /^unfreeze/i }));
      fireEvent.click(screen.getByRole('button', { name: /unfreeze and keep editing/i }));
      expect(await screen.findByText(/could not unfreeze.*disk is read-only/i)).toBeInTheDocument();
    });
  });

  it('unsubscribes on unmount', async () => {
    const un1 = jest.fn();
    const un2 = jest.fn();
    mockOnMigrated.mockReturnValue(un1);
    mockOnCleared.mockReturnValue(un2);
    const { unmount } = render(<SdMigratedBanner />);
    await waitFor(() => expect(mockGetMigratedSds).toHaveBeenCalled());
    unmount();
    expect(un1).toHaveBeenCalled();
    expect(un2).toHaveBeenCalled();
  });
});
