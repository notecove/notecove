/**
 * Accessibility tests for ChatChannelHeader (WCAG 1.3.1, 4.1.2; gh#131 ADR review).
 *
 * The channel name used to be a Typography with role="button" and no heading semantics -
 * an explicit role overrides the implicit one a heading element would otherwise expose, so
 * axe's "heading-order"/landmark checks and a real panel-title outline both need it to be a
 * true h2 while keeping the click-to-edit affordance on an inner element.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelHeader } from '../ChatChannelHeader';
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

describe('ChatChannelHeader accessibility', () => {
  it('exposes the channel name as a heading, not as a button', () => {
    render(<ChatChannelHeader channel={makeChannel()} onUpdate={jest.fn()} />);
    expect(screen.getByRole('heading', { level: 2, name: '# general' })).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-name')).toHaveAttribute('role', 'button');
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <ChatChannelHeader channel={makeChannel()} onUpdate={jest.fn()} />
    );
    await expectNoA11yViolations(container);
  });

  it('has no axe violations while editing the name', async () => {
    const { container } = render(
      <ChatChannelHeader channel={makeChannel()} onUpdate={jest.fn()} />
    );
    screen.getByTestId('chat-channel-name').click();
    await expectNoA11yViolations(container);
  });
});
