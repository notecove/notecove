import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelHeader } from '../ChatChannelHeader';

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

describe('ChatChannelHeader', () => {
  it('enters name edit mode via Enter key on the channel name (gh#131 code review Finding - Accessibility)', () => {
    render(<ChatChannelHeader channel={makeChannel()} onUpdate={jest.fn()} />);
    const name = screen.getByTestId('chat-channel-name');
    expect(name).toHaveAttribute('role', 'button');
    expect(name).toHaveAttribute('tabIndex', '0');
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(screen.getByLabelText('Channel name')).toBeInTheDocument();
  });

  it('enters description edit mode via Space key on the channel description (gh#131 code review Finding - Accessibility)', () => {
    render(<ChatChannelHeader channel={makeChannel()} onUpdate={jest.fn()} />);
    const description = screen.getByTestId('chat-channel-description');
    expect(description).toHaveAttribute('role', 'button');
    expect(description).toHaveAttribute('tabIndex', '0');
    fireEvent.keyDown(description, { key: ' ' });
    expect(screen.getByLabelText('Channel description')).toBeInTheDocument();
  });
});
