import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChannelHistoryView } from '../ChannelHistoryView';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- test helper
const Y = require('yjs');

function makeEmptyChannelUpdate(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap('messages'); // touch so the doc has a defined state
  return Y.encodeStateAsUpdate(doc);
}

const mockGetSessions = jest.fn();
const mockCreateTag = jest.fn();

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      chatChannelHistory: {
        getSessions: mockGetSessions,
        createTag: mockCreateTag,
      },
    },
    writable: true,
  });
});

afterEach(() => {
  mockGetSessions.mockReset();
  mockCreateTag.mockReset();
});

describe('ChannelHistoryView — accessibility', () => {
  it('gives the timeline scrubber an aria-label (gh#131 code review Finding - Accessibility)', async () => {
    const ts = 1711471200000;
    mockGetSessions.mockResolvedValue([
      {
        id: 'session-1',
        startTime: ts,
        endTime: ts + 1000,
        updateCount: 1,
        instanceIds: ['inst-1'],
        updates: [
          { instanceId: 'inst-1', timestamp: ts, sequence: 1, data: makeEmptyChannelUpdate() },
        ],
        tags: [],
      },
    ]);

    render(<ChannelHistoryView channelId="channel1" onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('slider', { name: 'History timeline position' })).toBeInTheDocument();
    });
  });

  it('renders the overlay title as a level-2 heading (gh#131 code review Finding - Accessibility)', async () => {
    mockGetSessions.mockResolvedValue([]);
    render(<ChannelHistoryView channelId="channel1" onClose={jest.fn()} />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Channel History' })
      ).toBeInTheDocument();
    });
  });

  it('gives the tag-name field an accessible label (gh#131 code review Finding - Accessibility)', async () => {
    const ts = 1711471200000;
    mockGetSessions.mockResolvedValue([
      {
        id: 'session-1',
        startTime: ts,
        endTime: ts + 1000,
        updateCount: 1,
        instanceIds: ['inst-1'],
        updates: [
          { instanceId: 'inst-1', timestamp: ts, sequence: 1, data: makeEmptyChannelUpdate() },
        ],
        tags: [],
      },
    ]);
    render(<ChannelHistoryView channelId="channel1" onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByTestId('channel-history-create-tag-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('channel-history-create-tag-btn'));
    expect(screen.getByLabelText('Tag name')).toBeInTheDocument();
  });

  it('renders as a real modal dialog and closes on Escape (gh#131 code review Finding - Accessibility)', async () => {
    mockGetSessions.mockResolvedValue([]);
    const onClose = jest.fn();
    render(<ChannelHistoryView channelId="channel1" onClose={onClose} />);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
