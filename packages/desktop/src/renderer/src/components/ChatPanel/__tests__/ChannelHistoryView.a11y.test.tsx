/**
 * Accessibility test for ChannelHistoryView's session list (axe "list"
 * rule, WCAG 1.3.1): List directly contained a bare ListItemButton
 * (renders as a <div>) instead of only <li> children.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChannelHistoryView } from '../ChannelHistoryView';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- test helper
const Y = require('yjs');

function makeEmptyChannelUpdate(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap('messages');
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

describe('ChannelHistoryView accessibility', () => {
  it('has no axe violations when the session list is shown', async () => {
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
      {
        id: 'session-2',
        startTime: ts + 5000,
        endTime: ts + 6000,
        updateCount: 1,
        instanceIds: ['inst-1'],
        updates: [
          {
            instanceId: 'inst-1',
            timestamp: ts + 5000,
            sequence: 1,
            data: makeEmptyChannelUpdate(),
          },
        ],
        tags: [],
      },
    ]);

    // MUI's Dialog renders via a React Portal to document.body, not into
    // RTL's default container, so the scan target must be baseElement.
    const { baseElement } = render(<ChannelHistoryView channelId="channel1" onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByTestId('channel-history-session-item')).toHaveLength(2);
    });

    await expectNoA11yViolations(baseElement);
  });
});
