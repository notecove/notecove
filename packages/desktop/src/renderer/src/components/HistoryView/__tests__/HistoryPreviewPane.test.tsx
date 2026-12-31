/**
 * Tests for HistoryPreviewPane component.
 */

import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistoryPreviewPane } from '../HistoryPreviewPane';

// Mock electronAPI
const mockGetFullStateAt = jest.fn();

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      history: { getFullStateAt: mockGetFullStateAt },
      task: { get: jest.fn() },
      note: { getMetadata: jest.fn() },
      mention: { getUsers: jest.fn().mockResolvedValue([]) },
    },
    writable: true,
  });
});

afterEach(() => {
  mockGetFullStateAt.mockReset();
});

// Minimal Yjs doc that produces an empty content fragment
function makeEmptyYjsState(): Uint8Array {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- test helper
  const Y = require('yjs');
  const doc = new Y.Doc();
  doc.getXmlFragment('content'); // touch the fragment so it exists
  return Y.encodeStateAsUpdate(doc);
}

function makeSession(overrides?: Partial<Parameters<typeof HistoryPreviewPane>[0]['session']>) {
  const ts = 1711471200123; // 2024-03-26T18:00:00.123Z
  return {
    id: 'test-session',
    startTime: ts,
    endTime: ts + 60000,
    updateCount: 1,
    instanceIds: ['inst-1'],
    updates: [
      {
        instanceId: 'inst-1',
        timestamp: ts,
        sequence: 1,
        data: new Uint8Array(),
      },
    ],
    ...overrides,
  };
}

describe('HistoryPreviewPane — timestamp formatting', () => {
  it('displays milliseconds in the scrubber position caption', async () => {
    const state = makeEmptyYjsState();
    mockGetFullStateAt.mockResolvedValue(state);
    const session = makeSession();

    render(
      <HistoryPreviewPane
        session={session}
        noteId="test-note"
        onRestore={jest.fn()}
        onDuplicate={jest.fn()}
      />
    );

    await waitFor(() => {
      // Both the slider value label and the caption show milliseconds
      const matches = screen.getAllByText(/\.\d{3}\s/);
      expect(matches.length).toBeGreaterThanOrEqual(1);
    });
  });
});

describe('HistoryPreviewPane — accessibility', () => {
  it('gives the timeline scrubber an aria-label (gh#131 code review Finding - Accessibility)', async () => {
    const state = makeEmptyYjsState();
    mockGetFullStateAt.mockResolvedValue(state);
    const session = makeSession();

    render(
      <HistoryPreviewPane
        session={session}
        noteId="test-note"
        onRestore={jest.fn()}
        onDuplicate={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('slider', { name: 'History timeline position' })).toBeInTheDocument();
    });
  });
});

describe('HistoryPreviewPane — flash elimination', () => {
  it('does not show loading spinner during scrubber-driven content updates', async () => {
    const state = makeEmptyYjsState();
    // Simulate slow IPC: resolve after a short delay
    mockGetFullStateAt.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(state), 50))
    );

    const ts = 1711471200000;
    const session = makeSession({
      updates: [
        { instanceId: 'inst-1', timestamp: ts, sequence: 1, data: new Uint8Array() },
        { instanceId: 'inst-1', timestamp: ts + 1000, sequence: 2, data: new Uint8Array() },
        { instanceId: 'inst-1', timestamp: ts + 2000, sequence: 3, data: new Uint8Array() },
      ],
      updateCount: 3,
    });

    render(
      <HistoryPreviewPane
        session={session}
        noteId="test-note"
        onRestore={jest.fn()}
        onDuplicate={jest.fn()}
      />
    );

    // Wait for initial load
    await waitFor(() => {
      expect(screen.getByTestId('history-preview-content')).toBeInTheDocument();
    });

    // Move the slider — content should not show a spinner
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: 0 } });

    // During the loading period, the preview content should remain visible (no spinner)
    expect(screen.getByTestId('history-preview-content')).toBeInTheDocument();
    // CircularProgress should NOT be visible
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    // After IPC completes, content should still be there
    await waitFor(() => {
      expect(screen.getByTestId('history-preview-content')).toBeInTheDocument();
    });
  });

  it('caches reconstructed states for revisited positions', async () => {
    const state = makeEmptyYjsState();
    mockGetFullStateAt.mockResolvedValue(state);

    const ts = 1711471200000;
    const session = makeSession({
      updates: [
        { instanceId: 'inst-1', timestamp: ts, sequence: 1, data: new Uint8Array() },
        { instanceId: 'inst-1', timestamp: ts + 1000, sequence: 2, data: new Uint8Array() },
      ],
      updateCount: 2,
    });

    render(
      <HistoryPreviewPane
        session={session}
        noteId="test-note"
        onRestore={jest.fn()}
        onDuplicate={jest.fn()}
      />
    );

    // Wait for initial load (position 1, i.e., second update)
    await waitFor(() => {
      expect(screen.getByTestId('history-preview-content')).toBeInTheDocument();
    });

    const initialCallCount = mockGetFullStateAt.mock.calls.length;

    // Move to position 0
    const slider = screen.getByRole('slider');
    await act(async () => {
      fireEvent.change(slider, { target: { value: 0 } });
    });

    await waitFor(() => {
      expect(mockGetFullStateAt.mock.calls.length).toBe(initialCallCount + 1);
    });

    // Move back to position 1 — should NOT trigger another IPC call (cached)
    await act(async () => {
      fireEvent.change(slider, { target: { value: 1 } });
    });

    // Wait a bit to ensure no additional IPC call fires
    await new Promise((r) => setTimeout(r, 200));
    expect(mockGetFullStateAt.mock.calls.length).toBe(initialCallCount + 1);
  });
});
