/**
 * UpdateNotification Tests
 *
 * Tests the update notification banner component that appears when
 * an update is available, downloading, or ready to install.
 */

import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { UpdateNotification } from '../UpdateNotification';

// Mock electronAPI.update
type UpdateCallback = (...args: unknown[]) => void;

const listeners: Record<string, UpdateCallback> = {};
const mockUpdateApi = {
  checkForUpdates: jest.fn().mockResolvedValue(undefined),
  installUpdate: jest.fn().mockResolvedValue(undefined),
  onChecking: jest.fn((cb: UpdateCallback) => {
    listeners['checking'] = cb;
    return () => {
      delete listeners['checking'];
    };
  }),
  onUpdateAvailable: jest.fn((cb: UpdateCallback) => {
    listeners['available'] = cb;
    return () => {
      delete listeners['available'];
    };
  }),
  onUpdateNotAvailable: jest.fn((cb: UpdateCallback) => {
    listeners['notAvailable'] = cb;
    return () => {
      delete listeners['notAvailable'];
    };
  }),
  onDownloadProgress: jest.fn((cb: UpdateCallback) => {
    listeners['progress'] = cb;
    return () => {
      delete listeners['progress'];
    };
  }),
  onUpdateDownloaded: jest.fn((cb: UpdateCallback) => {
    listeners['downloaded'] = cb;
    return () => {
      delete listeners['downloaded'];
    };
  }),
  onUpdateError: jest.fn((cb: UpdateCallback) => {
    listeners['error'] = cb;
    return () => {
      delete listeners['error'];
    };
  }),
};

beforeAll(() => {
  (window as any).electronAPI = {
    ...(window as any).electronAPI,
    update: mockUpdateApi,
  };
});

describe('UpdateNotification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Clear listeners
    Object.keys(listeners).forEach((key) => delete listeners[key]);
  });

  it('should render nothing when no update state', () => {
    const { container } = render(<UpdateNotification />);
    expect(container.firstChild).toBeNull();
  });

  it('should not show banner during checking state', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['checking']?.();
    });

    expect(screen.queryByText(/checking for updates/i)).not.toBeInTheDocument();
    expect(document.querySelector('[data-testid="update-notification"]')).toBeNull();
  });

  it('should hide banner when no update is available', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['checking']?.();
    });

    // No banner during checking
    expect(document.querySelector('[data-testid="update-notification"]')).toBeNull();

    act(() => {
      listeners['notAvailable']?.({ version: '0.3.5' });
    });

    expect(screen.queryByText(/checking for updates/i)).not.toBeInTheDocument();
  });

  it('should show download progress during download', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['available']?.({ version: '0.4.0' });
    });

    act(() => {
      listeners['progress']?.({
        percent: 50,
        bytesPerSecond: 1024,
        transferred: 512,
        total: 1024,
      });
    });

    expect(screen.getByText(/50%/)).toBeInTheDocument();
  });

  it('should show "Update ready" when update downloaded', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['downloaded']?.({ version: '0.4.0' });
    });

    expect(screen.getByRole('button', { name: /restart now/i })).toBeInTheDocument();
  });

  it('should call installUpdate when clicking "Restart Now"', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['downloaded']?.({ version: '0.4.0' });
    });

    const restartButton = screen.getByRole('button', { name: /restart now/i });
    fireEvent.click(restartButton);

    expect(mockUpdateApi.installUpdate).toHaveBeenCalledTimes(1);
  });

  it('should dismiss notification when clicking "Later"', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['downloaded']?.({ version: '0.4.0' });
    });

    const laterButton = screen.getByRole('button', { name: /later/i });
    fireEvent.click(laterButton);

    // After dismissing, the notification should not be visible
    expect(screen.queryByText(/restart/i)).not.toBeInTheDocument();
  });

  it('should show error message on update error', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['error']?.('Network timeout');
    });

    expect(screen.getByText(/network timeout/i)).toBeInTheDocument();
  });

  it('should register all event listeners on mount', () => {
    render(<UpdateNotification />);

    expect(mockUpdateApi.onChecking).toHaveBeenCalledTimes(1);
    expect(mockUpdateApi.onUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(mockUpdateApi.onUpdateNotAvailable).toHaveBeenCalledTimes(1);
    expect(mockUpdateApi.onDownloadProgress).toHaveBeenCalledTimes(1);
    expect(mockUpdateApi.onUpdateDownloaded).toHaveBeenCalledTimes(1);
    expect(mockUpdateApi.onUpdateError).toHaveBeenCalledTimes(1);
  });

  it('should clean up listeners on unmount', () => {
    const unsubChecking = jest.fn();
    const unsubAvailable = jest.fn();
    const unsubNotAvailable = jest.fn();
    const unsubProgress = jest.fn();
    const unsubDownloaded = jest.fn();
    const unsubError = jest.fn();

    mockUpdateApi.onChecking.mockReturnValueOnce(unsubChecking);
    mockUpdateApi.onUpdateAvailable.mockReturnValueOnce(unsubAvailable);
    mockUpdateApi.onUpdateNotAvailable.mockReturnValueOnce(unsubNotAvailable);
    mockUpdateApi.onDownloadProgress.mockReturnValueOnce(unsubProgress);
    mockUpdateApi.onUpdateDownloaded.mockReturnValueOnce(unsubDownloaded);
    mockUpdateApi.onUpdateError.mockReturnValueOnce(unsubError);

    const { unmount } = render(<UpdateNotification />);
    unmount();

    expect(unsubChecking).toHaveBeenCalled();
    expect(unsubAvailable).toHaveBeenCalled();
    expect(unsubNotAvailable).toHaveBeenCalled();
    expect(unsubProgress).toHaveBeenCalled();
    expect(unsubDownloaded).toHaveBeenCalled();
    expect(unsubError).toHaveBeenCalled();
  });
});

describe('UpdateNotification error auto-dismiss', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.keys(listeners).forEach((key) => delete listeners[key]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should auto-dismiss error banner after 10 seconds', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['error']?.('404 Not Found');
    });

    expect(screen.getByText(/404 not found/i)).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(10_000);
    });

    expect(screen.queryByText(/404 not found/i)).not.toBeInTheDocument();
  });

  it('should not auto-dismiss error before 10 seconds', () => {
    render(<UpdateNotification />);

    act(() => {
      listeners['error']?.('Connection failed');
    });

    act(() => {
      jest.advanceTimersByTime(9_999);
    });

    expect(screen.getByText(/connection failed/i)).toBeInTheDocument();
  });

  it('should clear auto-dismiss timer on unmount', () => {
    const { unmount } = render(<UpdateNotification />);

    act(() => {
      listeners['error']?.('Some error');
    });

    unmount();

    // Should not throw when timer fires after unmount
    expect(() => {
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
    }).not.toThrow();
  });
});
