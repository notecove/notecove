/**
 * ChatThreadsList Tests (gh#131 Threads nav item)
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChatThreadsList } from '../ChatThreadsList';
import type { ChatThreadSummaryResponse } from '../../../types/electron';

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

describe('ChatThreadsList', () => {
  it('renders a back button that calls onBack', () => {
    const onBack = jest.fn();
    render(
      <ChatThreadsList threads={[]} loading={false} onThreadSelect={jest.fn()} onBack={onBack} />
    );

    fireEvent.click(screen.getByTestId('chat-threads-back-button'));
    expect(onBack).toHaveBeenCalled();
  });

  it('renders an empty state when there are no threads', () => {
    render(
      <ChatThreadsList threads={[]} loading={false} onThreadSelect={jest.fn()} onBack={jest.fn()} />
    );
    expect(screen.getByText('No threads yet')).toBeInTheDocument();
  });

  it('renders each thread with its channel name and an unread dot when unread', () => {
    const threads = [
      createThread({ unread: true }),
      createThread({ message: { ...createThread().message, id: 'message-2' }, unread: false }),
    ];
    render(
      <ChatThreadsList
        threads={threads}
        loading={false}
        onThreadSelect={jest.fn()}
        onBack={jest.fn()}
      />
    );

    expect(screen.getByTestId('chat-thread-item-message-1')).toBeInTheDocument();
    expect(screen.getByTestId('chat-thread-item-message-2')).toBeInTheDocument();
    expect(screen.getByTestId('chat-thread-unread-dot-message-1')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread-unread-dot-message-2')).not.toBeInTheDocument();
    expect(screen.getAllByText('# general')).toHaveLength(2);
  });

  it('gives the unread dot a text alternative for screen readers (gh#131 code review Finding - Accessibility)', () => {
    render(
      <ChatThreadsList
        threads={[createThread({ unread: true })]}
        loading={false}
        onThreadSelect={jest.fn()}
        onBack={jest.fn()}
      />
    );
    const dot = screen.getByTestId('chat-thread-unread-dot-message-1');
    expect(dot).toHaveAttribute('aria-label', 'Unread messages');
    expect(dot).toHaveAttribute('role', 'img');
  });

  it('shows the originating message text, abbreviated when it is long', () => {
    const longContent = 'a'.repeat(200);
    const threads = [
      createThread({ message: { ...createThread().message, content: longContent } }),
    ];
    render(
      <ChatThreadsList
        threads={threads}
        loading={false}
        onThreadSelect={jest.fn()}
        onBack={jest.fn()}
      />
    );

    const item = screen.getByTestId('chat-thread-item-message-1');
    expect(item).toHaveTextContent('Alice:');
    const shown = item.textContent ?? '';
    expect(shown.length).toBeLessThan(longContent.length);
    expect(shown).toContain('…');
  });

  it('calls onThreadSelect with the channel and message id when a thread is clicked', () => {
    const onThreadSelect = jest.fn();
    const threads = [createThread()];
    render(
      <ChatThreadsList
        threads={threads}
        loading={false}
        onThreadSelect={onThreadSelect}
        onBack={jest.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('chat-thread-item-message-1'));
    expect(onThreadSelect).toHaveBeenCalledWith('channel-1', 'message-1');
  });
});
