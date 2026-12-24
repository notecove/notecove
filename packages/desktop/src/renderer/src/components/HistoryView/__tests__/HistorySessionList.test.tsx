/**
 * Tests for HistorySessionList two-level hierarchy.
 *
 * Sessions should be expandable to show sub-batches (1-minute windows).
 * Selecting a batch should call onBatchSelect with the batch's updates.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistorySessionList } from '../HistorySessionList';

// Mock electronAPI (needed for tag operations)
beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      history: {
        updateTag: jest.fn(),
        deleteTag: jest.fn(),
      },
    },
    writable: true,
  });
});

function makeUpdate(timestamp: number, instanceId = 'inst-1') {
  return { instanceId, timestamp, sequence: 1, data: new Uint8Array() };
}

function makeSession(id: string, startTime: number, updates: ReturnType<typeof makeUpdate>[]) {
  return {
    id,
    startTime,
    endTime: updates[updates.length - 1]?.timestamp ?? startTime,
    updateCount: updates.length,
    instanceIds: ['inst-1'],
    updates,
    tags: [],
  };
}

describe('HistorySessionList — two-level hierarchy', () => {
  it('renders session items', () => {
    const t0 = 1711471200000;
    const sessions = [makeSession('s1', t0, [makeUpdate(t0), makeUpdate(t0 + 10_000)])];

    render(
      <HistorySessionList sessions={sessions} selectedSession={null} onSessionSelect={jest.fn()} />
    );

    expect(screen.getByTestId('history-session-list')).toBeInTheDocument();
    expect(screen.getAllByTestId('history-session-item')).toHaveLength(1);
  });

  it('shows sub-batch count when session has multiple batches', () => {
    const t0 = 1711471200000;
    // Create a session with updates spanning 3 minutes (3 batches)
    const updates = [
      makeUpdate(t0),
      makeUpdate(t0 + 30_000), // same batch (30s)
      makeUpdate(t0 + 70_000), // new batch (70s)
      makeUpdate(t0 + 150_000), // new batch (150s)
    ];
    const sessions = [makeSession('s1', t0, updates)];

    render(
      <HistorySessionList sessions={sessions} selectedSession={null} onSessionSelect={jest.fn()} />
    );

    // Should indicate 3 batches
    expect(screen.getByText(/3 batches/)).toBeInTheDocument();
  });

  it('expands session to show sub-batches when clicked', () => {
    const t0 = 1711471200000;
    const updates = [
      makeUpdate(t0),
      makeUpdate(t0 + 70_000), // new batch
    ];
    const sessions = [makeSession('s1', t0, updates)];
    const onSessionSelect = jest.fn();

    render(
      <HistorySessionList
        sessions={sessions}
        selectedSession={sessions[0]!}
        onSessionSelect={onSessionSelect}
      />
    );

    // When session is selected, sub-batches should be visible
    const batchItems = screen.getAllByTestId('history-batch-item');
    expect(batchItems.length).toBe(2);
  });

  it('calls onBatchSelect when a batch is clicked', () => {
    const t0 = 1711471200000;
    const updates = [
      makeUpdate(t0),
      makeUpdate(t0 + 70_000), // new batch
    ];
    const sessions = [makeSession('s1', t0, updates)];
    const onBatchSelect = jest.fn();

    render(
      <HistorySessionList
        sessions={sessions}
        selectedSession={sessions[0]!}
        onSessionSelect={jest.fn()}
        onBatchSelect={onBatchSelect}
      />
    );

    const batchItems = screen.getAllByTestId('history-batch-item');
    fireEvent.click(batchItems[1]!);

    expect(onBatchSelect).toHaveBeenCalledTimes(1);
    // Should be called with the second batch's updates
    expect(onBatchSelect.mock.calls[0]![0].updates).toHaveLength(1);
    expect(onBatchSelect.mock.calls[0]![0].updates[0].timestamp).toBe(t0 + 70_000);
  });

  it('does not show batch indicators for sessions with only 1 batch', () => {
    const t0 = 1711471200000;
    const updates = [makeUpdate(t0), makeUpdate(t0 + 10_000)];
    const sessions = [makeSession('s1', t0, updates)];

    render(
      <HistorySessionList sessions={sessions} selectedSession={null} onSessionSelect={jest.fn()} />
    );

    // Single batch — no batch count shown
    expect(screen.queryByText(/batches/)).not.toBeInTheDocument();
  });
});
