/**
 * Accessibility tests for ChatChannelList (WCAG 1.3.1, 4.1.2; gh#131 ADR review).
 *
 * The "Channels" title used to be a plain overline Typography with no heading semantics -
 * it is this middle pane's own panel title, swapped in for NotesListPanelHeader's title, and
 * must expose the same real h2 every other panel title does.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelList } from '../ChatChannelList';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

function makeChannel(overrides: Partial<ChatChannelResponse> = {}): ChatChannelResponse {
  return {
    id: 'channel1',
    sdId: 'sd1',
    name: 'general',
    participants: ['alice'],
    pinnedLinkId: null,
    description: null,
    deleted: false,
    created: Date.now(),
    modified: Date.now(),
    ...overrides,
  };
}

describe('ChatChannelList accessibility', () => {
  it('exposes "Channels" as a level-2 heading', () => {
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
      />
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Channels' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <ChatChannelList
        channels={[makeChannel(), makeChannel({ id: 'channel2', name: 'random' })]}
        selectedChannelId="channel1"
        onChannelSelect={jest.fn()}
        onCreateChannel={jest.fn()}
        onDeleteChannel={jest.fn()}
        onShowRecentlyDeleted={jest.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});
