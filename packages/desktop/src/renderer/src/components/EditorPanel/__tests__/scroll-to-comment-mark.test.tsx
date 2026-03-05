/**
 * Tests for scroll-to-comment-mark behavior
 *
 * When a comment thread is selected in the CommentPanel, the editor should:
 * 1. Scroll to the matching commentMark element in the document
 * 2. Add the .comment-active class to highlight it
 * 3. Remove .comment-active when selection changes or clears
 */

import { useRef, useEffect, useState } from 'react';
import { render, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useScrollToCommentMark } from '../useScrollToCommentMark';

/**
 * Test harness component that renders comment mark spans and uses the hook
 */
function TestComponent({
  selectedThreadId,
}: {
  selectedThreadId: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  useScrollToCommentMark(selectedThreadId, containerRef);

  return (
    <div ref={containerRef} data-testid="editor-container">
      <p>Some text before</p>
      <p>
        Text with{' '}
        <span className="comment-highlight" data-thread-id="thread-1" data-comment-mark="">
          first comment
        </span>{' '}
        here
      </p>
      <p>
        More text with{' '}
        <span className="comment-highlight" data-thread-id="thread-2" data-comment-mark="">
          second comment
        </span>{' '}
        here
      </p>
      <p>
        Multi-span comment:{' '}
        <span className="comment-highlight" data-thread-id="thread-3" data-comment-mark="">
          part one
        </span>
      </p>
      <p>
        <span className="comment-highlight" data-thread-id="thread-3" data-comment-mark="">
          part two
        </span>
      </p>
    </div>
  );
}

/**
 * Wrapper that allows re-rendering with a new selectedThreadId
 */
function ControlledTestComponent() {
  const [threadId, setThreadId] = useState<string | null>(null);

  // Expose setter for tests
  useEffect(() => {
    (window as unknown as Record<string, unknown>)['__setThreadId'] = setThreadId;
    return () => {
      delete (window as unknown as Record<string, unknown>)['__setThreadId'];
    };
  }, []);

  return <TestComponent selectedThreadId={threadId} />;
}

describe('scroll-to-comment-mark', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // Mock scrollIntoView since jsdom doesn't implement it
    Element.prototype.scrollIntoView = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('should scroll to and highlight the matching comment mark when selected', () => {
    render(<TestComponent selectedThreadId="thread-1" />);

    // Advance past the 50ms delay
    act(() => {
      jest.advanceTimersByTime(50);
    });

    const span = document.querySelector('[data-thread-id="thread-1"]')!;
    expect(span.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'nearest',
    });
    expect(span.classList.contains('comment-active')).toBe(true);
  });

  it('should not highlight other comment marks', () => {
    render(<TestComponent selectedThreadId="thread-1" />);

    act(() => {
      jest.advanceTimersByTime(50);
    });

    const otherSpan = document.querySelector('[data-thread-id="thread-2"]')!;
    expect(otherSpan.classList.contains('comment-active')).toBe(false);
  });

  it('should highlight all spans for a multi-span comment mark', () => {
    render(<TestComponent selectedThreadId="thread-3" />);

    act(() => {
      jest.advanceTimersByTime(50);
    });

    const spans = document.querySelectorAll('[data-thread-id="thread-3"]');
    expect(spans).toHaveLength(2);
    spans.forEach((span) => {
      expect(span.classList.contains('comment-active')).toBe(true);
    });

    // Only the first span should have scrollIntoView called
    expect(spans[0]!.scrollIntoView).toHaveBeenCalled();
  });

  it('should remove highlight when selection changes to a different thread', () => {
    render(<ControlledTestComponent />);
    const setThreadId = (window as unknown as Record<string, unknown>)['__setThreadId'] as (
      id: string | null
    ) => void;

    // Select thread-1
    act(() => {
      setThreadId('thread-1');
    });
    act(() => {
      jest.advanceTimersByTime(50);
    });

    const span1 = document.querySelector('[data-thread-id="thread-1"]')!;
    expect(span1.classList.contains('comment-active')).toBe(true);

    // Switch to thread-2
    act(() => {
      setThreadId('thread-2');
    });
    act(() => {
      jest.advanceTimersByTime(50);
    });

    expect(span1.classList.contains('comment-active')).toBe(false);
    const span2 = document.querySelector('[data-thread-id="thread-2"]')!;
    expect(span2.classList.contains('comment-active')).toBe(true);
  });

  it('should remove highlight when selection is cleared (null)', () => {
    render(<ControlledTestComponent />);
    const setThreadId = (window as unknown as Record<string, unknown>)['__setThreadId'] as (
      id: string | null
    ) => void;

    // Select thread-1
    act(() => {
      setThreadId('thread-1');
    });
    act(() => {
      jest.advanceTimersByTime(50);
    });

    const span1 = document.querySelector('[data-thread-id="thread-1"]')!;
    expect(span1.classList.contains('comment-active')).toBe(true);

    // Clear selection
    act(() => {
      setThreadId(null);
    });

    expect(span1.classList.contains('comment-active')).toBe(false);
  });

  it('should do nothing when selectedThreadId has no matching DOM element (orphaned)', () => {
    render(<TestComponent selectedThreadId="nonexistent-thread" />);

    act(() => {
      jest.advanceTimersByTime(50);
    });

    // No errors thrown, no elements highlighted
    const activeElements = document.querySelectorAll('.comment-active');
    expect(activeElements).toHaveLength(0);
  });

  it('should do nothing when selectedThreadId is null', () => {
    render(<TestComponent selectedThreadId={null} />);

    act(() => {
      jest.advanceTimersByTime(50);
    });

    const activeElements = document.querySelectorAll('.comment-active');
    expect(activeElements).toHaveLength(0);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});
