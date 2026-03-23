/**
 * WhatsNewDialog Tests
 *
 * Tests for the "What's New" dialog shown on first run of a new version.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WhatsNewDialog } from '../WhatsNewDialog';
import type { ChangelogEntry } from '../../../utils/version';

const makeEntry = (version: string, content: string): ChangelogEntry => ({
  version,
  date: `2026-01-0${version.slice(-1)}`,
  title: `v${version}`,
  content,
});

const sampleEntries: ChangelogEntry[] = [
  makeEntry('0.3.10', '### New Features\n- **Feature A** — Cool thing'),
  makeEntry('0.3.9', '### Bug Fixes\n- **Bug B** — Fixed something'),
];

describe('WhatsNewDialog', () => {
  it('renders when open is true', () => {
    render(<WhatsNewDialog open={true} entries={sampleEntries} onClose={jest.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not render when open is false', () => {
    render(<WhatsNewDialog open={false} entries={sampleEntries} onClose={jest.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a version heading for each entry', () => {
    render(<WhatsNewDialog open={true} entries={sampleEntries} onClose={jest.fn()} />);
    expect(screen.getByText('v0.3.10')).toBeInTheDocument();
    expect(screen.getByText('v0.3.9')).toBeInTheDocument();
  });

  it('passes changelog content to the markdown renderer', () => {
    render(<WhatsNewDialog open={true} entries={sampleEntries} onClose={jest.fn()} />);
    const markdownBlocks = screen.getAllByTestId('markdown-content');
    expect(markdownBlocks).toHaveLength(2);
    expect(markdownBlocks[0]).toHaveTextContent('### New Features');
    expect(markdownBlocks[1]).toHaveTextContent('### Bug Fixes');
  });

  it('calls onClose when the close button is clicked', () => {
    const onClose = jest.fn();
    render(<WhatsNewDialog open={true} entries={sampleEntries} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /got it/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders entries in descending version order (newest first)', () => {
    const ascendingEntries: ChangelogEntry[] = [
      makeEntry('0.3.8', '### Changes\\n- Old thing'),
      makeEntry('0.3.9', '### Changes\\n- Newer thing'),
      makeEntry('0.3.10', '### Changes\\n- Newest thing'),
    ];
    render(<WhatsNewDialog open={true} entries={ascendingEntries} onClose={jest.fn()} />);
    const headings = screen.getAllByText(/^v0\.3\.\d+$/);
    expect(headings[0]).toHaveTextContent('v0.3.10');
    expect(headings[1]).toHaveTextContent('v0.3.9');
    expect(headings[2]).toHaveTextContent('v0.3.8');
  });

  it('renders nothing when entries is empty', () => {
    render(<WhatsNewDialog open={true} entries={[]} onClose={jest.fn()} />);
    // Dialog still renders but has no version sections
    expect(screen.queryByText(/v0\./)).not.toBeInTheDocument();
  });
});
