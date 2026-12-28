import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse } from '../../../types/electron';
import { ChatChannelDeletedList } from '../ChatChannelDeletedList';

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

describe('ChatChannelDeletedList', () => {
  it('renders a deleted channel item per channel, keyed by id', () => {
    render(
      <ChatChannelDeletedList
        channels={[makeChannel(), makeChannel({ id: 'channel2', name: 'random' })]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={jest.fn()}
        onBack={jest.fn()}
      />
    );
    expect(screen.getByTestId('chat-channel-recently-deleted-list')).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-deleted-item-channel1')).toHaveTextContent('general');
    expect(screen.getByTestId('chat-channel-deleted-item-channel2')).toHaveTextContent('random');
  });

  it('calls onRestoreChannel with the channel id when the restore button is clicked', () => {
    const onRestoreChannel = jest.fn();
    render(
      <ChatChannelDeletedList
        channels={[makeChannel()]}
        onRestoreChannel={onRestoreChannel}
        onPurgeChannel={jest.fn()}
        onBack={jest.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('chat-channel-restore-button-channel1'));
    expect(onRestoreChannel).toHaveBeenCalledWith('channel1');
  });

  it('confirming the purge dialog calls onPurgeChannel with the channel id', () => {
    const onPurgeChannel = jest.fn();
    render(
      <ChatChannelDeletedList
        channels={[makeChannel()]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={onPurgeChannel}
        onBack={jest.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('chat-channel-purge-button-channel1'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Delete Permanently'));
    expect(onPurgeChannel).toHaveBeenCalledWith('channel1');
  });

  it('cancelling the purge dialog does not call onPurgeChannel', () => {
    const onPurgeChannel = jest.fn();
    render(
      <ChatChannelDeletedList
        channels={[makeChannel()]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={onPurgeChannel}
        onBack={jest.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('chat-channel-purge-button-channel1'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Cancel'));
    expect(onPurgeChannel).not.toHaveBeenCalled();
  });

  it('calls onBack when the back button is clicked', () => {
    const onBack = jest.fn();
    render(
      <ChatChannelDeletedList
        channels={[]}
        onRestoreChannel={jest.fn()}
        onPurgeChannel={jest.fn()}
        onBack={onBack}
      />
    );
    fireEvent.click(screen.getByTestId('chat-channel-recently-deleted-back-button'));
    expect(onBack).toHaveBeenCalled();
  });
});
