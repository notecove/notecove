import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistoryView } from '../HistoryView';

const mockGetTimeline = jest.fn();
const mockGetStats = jest.fn();

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      history: {
        getTimeline: mockGetTimeline,
        getStats: mockGetStats,
      },
    },
    writable: true,
  });
});

afterEach(() => {
  mockGetTimeline.mockReset();
  mockGetStats.mockReset();
});

describe('HistoryView — accessibility', () => {
  it('renders as a real modal dialog and closes on Escape (gh#131 code review Finding - Accessibility)', async () => {
    mockGetTimeline.mockResolvedValue([]);
    mockGetStats.mockResolvedValue(null);
    const onClose = jest.fn();

    render(<HistoryView noteId="note1" noteTitle="My Note" onClose={onClose} />);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(
      screen.getByRole('heading', { level: 2, name: /History — My Note/ })
    ).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('closes via the close button', async () => {
    mockGetTimeline.mockResolvedValue([]);
    mockGetStats.mockResolvedValue(null);
    const onClose = jest.fn();

    render(<HistoryView noteId="note1" noteTitle="My Note" onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByTestId('history-close-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('history-close-btn'));
    expect(onClose).toHaveBeenCalled();
  });
});
