import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelList } from '../ChatChannelList';

function makeChannel(overrides: Partial<ChatChannelResponse> = {}): ChatChannelResponse {
  return {
    id: 'channel1',
    sdId: 'sd1',
    name: 'general',
    participants: ['alice'],
    pinnedLinkId: null,
    deleted: false,
    created: Date.now(),
    modified: Date.now(),
    ...overrides,
  };
}

describe('ChatChannelList', () => {
  it('renders a channel item per channel, keyed by id', () => {
    render(
      <ChatChannelList
        channels={[makeChannel(), makeChannel({ id: 'channel2', name: 'random' })]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
      />
    );
    expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-item-channel1')).toHaveTextContent('general');
    expect(screen.getByTestId('chat-channel-item-channel2')).toHaveTextContent('random');
  });

  it('calls onChannelSelect with the channel id when an item is clicked', () => {
    const onChannelSelect = jest.fn();
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={onChannelSelect}
      />
    );
    fireEvent.click(screen.getByTestId('chat-channel-item-channel1'));
    expect(onChannelSelect).toHaveBeenCalledWith('channel1');
  });

  it('renders nothing visible but the empty list when there are no channels', () => {
    render(<ChatChannelList channels={[]} selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
    expect(screen.queryByTestId(/chat-channel-item-/)).not.toBeInTheDocument();
  });
});
