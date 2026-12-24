/**
 * Tests for HistoryDiffView component.
 *
 * ReactMarkdown is mocked (renders children as plain text in a div).
 * We verify that the correct annotated markdown strings (with HTML span tags)
 * are passed through to the ReactMarkdown mock.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistoryDiffView } from '../HistoryDiffView';

// Mock electronAPI.history.computeDiff
const mockComputeDiff = jest.fn();

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      history: { computeDiff: mockComputeDiff },
    },
    writable: true,
  });
});

afterEach(() => {
  mockComputeDiff.mockReset();
});

const pointA = { timestamp: 1000 };
const pointB = { timestamp: 2000 };

describe('HistoryDiffView — inline mode word-level highlighting', () => {
  it('passes annotated markdown with diff spans to ReactMarkdown for modified lines', async () => {
    mockComputeDiff.mockResolvedValue({
      textA: 'the quick brown fox',
      textB: 'the slow red fox',
      markdownA: 'the quick brown fox',
      markdownB: 'the slow red fox',
      hunks: [
        { type: 'delete', text: 'quick brown' },
        { type: 'insert', text: 'slow red' },
      ],
    });

    render(<HistoryDiffView noteId="test" pointA={pointA} pointB={pointB} />);

    await waitFor(() => {
      expect(screen.getByTestId('history-diff-view')).toBeInTheDocument();
    });

    // Switch to inline mode
    const inlineToggle = screen.getByTestId('history-diff-inline-toggle');
    fireEvent.click(inlineToggle);

    await waitFor(() => {
      expect(screen.getByTestId('history-diff-inline-view')).toBeInTheDocument();
    });

    // The ReactMarkdown mock renders children as text. Check that the annotated
    // markdown string containing diff spans is present in the rendered output.
    const inlineView = screen.getByTestId('history-diff-inline-view');
    const html = inlineView.innerHTML;

    // Should contain span tags (as escaped text from the mock, or as literal text)
    expect(html).toContain('diff-delete');
    expect(html).toContain('diff-insert');
  });

  it('does not include diff spans for pure deletions', async () => {
    mockComputeDiff.mockResolvedValue({
      textA: 'line one\nremoved line\nline three',
      textB: 'line one\nline three',
      markdownA: 'line one\n\nremoved line\n\nline three',
      markdownB: 'line one\n\nline three',
      hunks: [{ type: 'delete', text: 'removed line\n' }],
    });

    render(<HistoryDiffView noteId="test" pointA={pointA} pointB={pointB} />);

    await waitFor(() => {
      expect(screen.getByTestId('history-diff-view')).toBeInTheDocument();
    });

    const inlineToggle = screen.getByTestId('history-diff-inline-toggle');
    fireEvent.click(inlineToggle);

    await waitFor(() => {
      expect(screen.getByTestId('history-diff-inline-view')).toBeInTheDocument();
    });

    // Pure deletion should not include word-level span annotations
    const inlineView = screen.getByTestId('history-diff-inline-view');
    expect(inlineView.innerHTML).not.toContain('diff-delete');
    expect(inlineView.innerHTML).not.toContain('diff-insert');
  });

  it('renders no changes message when hunks are empty', async () => {
    mockComputeDiff.mockResolvedValue({
      textA: 'same text',
      textB: 'same text',
      markdownA: 'same text',
      markdownB: 'same text',
      hunks: [],
    });

    render(<HistoryDiffView noteId="test" pointA={pointA} pointB={pointB} />);

    await waitFor(() => {
      expect(screen.getByText('No changes between these two points')).toBeInTheDocument();
    });
  });
});

describe('HistoryDiffView — side-by-side mode word-level highlighting', () => {
  it('pane A shows diff-delete spans, pane B shows diff-insert spans', async () => {
    mockComputeDiff.mockResolvedValue({
      textA: 'the quick brown fox',
      textB: 'the slow red fox',
      markdownA: 'the quick brown fox',
      markdownB: 'the slow red fox',
      hunks: [
        { type: 'delete', text: 'quick brown' },
        { type: 'insert', text: 'slow red' },
      ],
    });

    render(<HistoryDiffView noteId="test" pointA={pointA} pointB={pointB} />);

    // Default mode is side-by-side
    await waitFor(() => {
      expect(screen.getByTestId('history-diff-pane-a')).toBeInTheDocument();
    });

    const paneA = screen.getByTestId('history-diff-pane-a');
    const paneB = screen.getByTestId('history-diff-pane-b');

    // Pane A should have delete annotations, not insert
    expect(paneA.innerHTML).toContain('diff-delete');
    expect(paneA.innerHTML).not.toContain('diff-insert');

    // Pane B should have insert annotations, not delete
    expect(paneB.innerHTML).toContain('diff-insert');
    expect(paneB.innerHTML).not.toContain('diff-delete');
  });

  it('pane A shows deleted lines, pane B does not', async () => {
    mockComputeDiff.mockResolvedValue({
      textA: 'line one\nremoved line\nline three',
      textB: 'line one\nline three',
      markdownA: 'line one\n\nremoved line\n\nline three',
      markdownB: 'line one\n\nline three',
      hunks: [{ type: 'delete', text: 'removed line\n' }],
    });

    render(<HistoryDiffView noteId="test" pointA={pointA} pointB={pointB} />);

    await waitFor(() => {
      expect(screen.getByTestId('history-diff-pane-a')).toBeInTheDocument();
    });

    const paneA = screen.getByTestId('history-diff-pane-a');
    const paneB = screen.getByTestId('history-diff-pane-b');

    expect(paneA.textContent).toContain('removed line');
    expect(paneB.textContent).not.toContain('removed line');
  });
});
