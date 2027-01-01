/**
 * Accessibility tests for ChatChannelDeletedList (WCAG 1.3.1, 4.1.2; gh#131 ADR review).
 *
 * "Recently Deleted" is this middle pane's own panel title while that view is active, and
 * must expose a real h2 the same as every other panel title.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelDeletedList } from '../ChatChannelDeletedList';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

function makeChannel(overrides: Partial<ChatChannelResponse> = {}): ChatChannelResponse {
  return {
    id: 'channel1',
    sdId: 'sd1',
    name: 'general',
    participants: ['alice'],
    pinnedLinkId: null,
    description: null,
    deleted: true,
    created: Date.now(),
    modified: Date.now(),
    ...overrides,
  };
}

describe('ChatChannelDeletedList accessibility', () => {
  it('exposes "Recently Deleted" as a level-2 heading', () => {
    render(
      <ChatChannelDeletedList
        channels={[makeChannel()]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={jest.fn()}
        onBack={jest.fn()}
      />
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Recently Deleted' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <ChatChannelDeletedList
        channels={[makeChannel(), makeChannel({ id: 'channel2', name: 'random' })]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={jest.fn()}
        onBack={jest.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});
