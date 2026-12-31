import { render, screen, fireEvent, within } from '@testing-library/react';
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
    description: null,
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

  it('renders a "Channels" header so the section is identifiable even when empty', () => {
    render(<ChatChannelList channels={[]} selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByText('Channels')).toBeInTheDocument();
  });

  it('shows an empty-state message when there are no channels', () => {
    render(<ChatChannelList channels={[]} selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByText('No channels yet')).toBeInTheDocument();
  });

  it('does not show the empty-state message when channels are present', () => {
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
      />
    );
    expect(screen.queryByText('No channels yet')).not.toBeInTheDocument();
  });

  it('does not render delete buttons when onDeleteChannel is not provided', () => {
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
      />
    );
    expect(screen.queryByTestId('chat-channel-delete-button-channel1')).not.toBeInTheDocument();
  });

  it('confirming the delete dialog calls onDeleteChannel with the channel id', () => {
    const onDeleteChannel = jest.fn();
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        onDeleteChannel={onDeleteChannel}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-delete-button-channel1'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Delete'));

    expect(onDeleteChannel).toHaveBeenCalledWith('channel1');
  });

  it('cancelling the delete dialog does not call onDeleteChannel', () => {
    const onDeleteChannel = jest.fn();
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        onDeleteChannel={onDeleteChannel}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-delete-button-channel1'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Cancel'));

    expect(onDeleteChannel).not.toHaveBeenCalled();
  });

  it('does not render the create-channel button when onCreateChannel is not provided', () => {
    render(<ChatChannelList channels={[]} selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.queryByTestId('chat-channel-create-button')).not.toBeInTheDocument();
  });

  it('submitting the create-channel dialog calls onCreateChannel and selects the new channel', async () => {
    const onChannelSelect = jest.fn();
    const onCreateChannel = jest
      .fn()
      .mockResolvedValue({ success: true, channelId: 'channel-new' });
    render(
      <ChatChannelList
        channels={[]}
        selectedChannelId={null}
        onChannelSelect={onChannelSelect}
        onCreateChannel={onCreateChannel}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-create-button'));
    const dialog = screen.getByTestId('chat-channel-create-dialog');
    fireEvent.change(
      within(dialog).getByTestId('chat-channel-create-name-input').querySelector('input')!,
      {
        target: { value: 'project-updates' },
      }
    );
    fireEvent.click(screen.getByTestId('chat-channel-create-submit'));

    await screen.findByTestId('chat-channel-list');
    expect(onCreateChannel).toHaveBeenCalledWith('project-updates');
    expect(onChannelSelect).toHaveBeenCalledWith('channel-new');
  });

  it('shows an error and keeps the dialog open when onCreateChannel fails', async () => {
    const onCreateChannel = jest.fn().mockResolvedValue({ success: false, error: 'boom' });
    render(
      <ChatChannelList
        channels={[]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        onCreateChannel={onCreateChannel}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-create-button'));
    fireEvent.change(screen.getByTestId('chat-channel-create-name-input').querySelector('input')!, {
      target: { value: 'project-updates' },
    });
    fireEvent.click(screen.getByTestId('chat-channel-create-submit'));

    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-create-dialog')).toBeInTheDocument();
  });

  it('cancelling the create-channel dialog does not call onCreateChannel', () => {
    const onCreateChannel = jest.fn();
    render(
      <ChatChannelList
        channels={[]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        onCreateChannel={onCreateChannel}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-create-button'));
    const dialog = screen.getByTestId('chat-channel-create-dialog');
    fireEvent.click(within(dialog).getByText('Cancel'));

    expect(onCreateChannel).not.toHaveBeenCalled();
  });

  it('shows an unread dot for a channel whose id is in unreadChannelIds (gh#131 unread indicators)', () => {
    render(
      <ChatChannelList
        channels={[makeChannel(), makeChannel({ id: 'channel2', name: 'random' })]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        unreadChannelIds={new Set(['channel2'])}
      />
    );
    expect(screen.queryByTestId('chat-channel-unread-dot-channel1')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-unread-dot-channel2')).toBeInTheDocument();
  });

  it('gives the unread dot a text alternative for screen readers (gh#131 code review Finding - Accessibility)', () => {
    render(
      <ChatChannelList
        channels={[makeChannel({ id: 'channel2', name: 'random' })]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        unreadChannelIds={new Set(['channel2'])}
      />
    );
    const dot = screen.getByTestId('chat-channel-unread-dot-channel2');
    expect(dot).toHaveAttribute('aria-label', 'Unread messages');
    expect(dot).toHaveAttribute('role', 'img');
  });

  it('shows no unread dots when unreadChannelIds is omitted', () => {
    render(
      <ChatChannelList
        channels={[makeChannel()]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
      />
    );
    expect(screen.queryByTestId('chat-channel-unread-dot-channel1')).not.toBeInTheDocument();
  });

  it('renders the Recently Deleted toggle when onShowRecentlyDeleted is provided', () => {
    const onShowRecentlyDeleted = jest.fn();
    render(
      <ChatChannelList
        channels={[]}
        selectedChannelId={null}
        onChannelSelect={jest.fn()}
        onShowRecentlyDeleted={onShowRecentlyDeleted}
      />
    );

    fireEvent.click(screen.getByTestId('chat-channel-recently-deleted-toggle'));
    expect(onShowRecentlyDeleted).toHaveBeenCalled();
  });
});
