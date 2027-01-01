/**
 * Accessibility tests for ChatThreadsList (WCAG 1.3.1, 4.1.2; gh#131 ADR review).
 *
 * "Threads" is this middle pane's own panel title while the Threads view is active, and must
 * expose a real h2 the same as every other panel title.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChatThreadsList } from '../ChatThreadsList';
import type { ChatThreadSummaryResponse } from '../../../types/electron';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

function createThread(
  overrides: Partial<ChatThreadSummaryResponse> = {}
): ChatThreadSummaryResponse {
  return {
    channelId: 'channel-1',
    channelName: 'general',
    unread: false,
    latestActivityCreated: 1000,
    message: {
      id: 'message-1',
      channelId: 'channel-1',
      authorId: 'user-1',
      authorName: 'Alice',
      authorHandle: '@alice',
      content: 'root message text',
      contentJson: null,
      created: 500,
      modified: 500,
      deleted: false,
      deletedAt: null,
      delivered: true,
      pending: [],
      replies: [],
      reactions: [],
    },
    ...overrides,
  };
}

describe('ChatThreadsList accessibility', () => {
  it('exposes "Threads" as a level-2 heading', () => {
    render(
      <ChatThreadsList
        threads={[createThread()]}
        loading={false}
        onThreadSelect={jest.fn()}
        onBack={jest.fn()}
      />
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Threads' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <ChatThreadsList
        threads={[createThread(), createThread({ channelId: 'channel-2', unread: true })]}
        loading={false}
        onThreadSelect={jest.fn()}
        onBack={jest.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});
