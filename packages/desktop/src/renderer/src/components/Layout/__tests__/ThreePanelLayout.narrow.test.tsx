/**
 * Narrow viewport behaviour (WCAG 1.4.10 Reflow): at 400% zoom the CSS viewport is ~320px, so the
 * three side-by-side panes are replaced by one visible pane plus a switcher.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThreePanelLayout } from '../ThreePanelLayout';

const setNarrow = (narrow: boolean): void => {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes('max-width'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
};

const renderLayout = (props: Partial<React.ComponentProps<typeof ThreePanelLayout>> = {}) =>
  render(
    <ThreePanelLayout
      leftPanel={<div>Left content</div>}
      middlePanel={<div>Middle content</div>}
      rightPanel={<div>Right content</div>}
      {...props}
    />
  );

describe('ThreePanelLayout at narrow widths', () => {
  afterEach(() => {
    // restore "no matchMedia" so other suites see jsdom's default
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it('shows all panes without a switcher on a wide viewport', () => {
    setNarrow(false);
    renderLayout();
    expect(screen.queryByRole('tablist', { name: 'Panes' })).not.toBeInTheDocument();
    expect(screen.getByText('Left content')).toBeVisible();
    expect(screen.getByText('Right content')).toBeVisible();
  });

  it('shows only the editor, with a labelled switcher, on a narrow viewport', () => {
    setNarrow(true);
    renderLayout();
    expect(screen.getByRole('tablist', { name: 'Panes' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Editor', selected: true })).toBeInTheDocument();
    expect(screen.getByText('Right content')).toBeVisible();
    expect(screen.getByText('Left content')).not.toBeVisible();
    expect(screen.getByText('Middle content')).not.toBeVisible();
  });

  it('switches pane when a tab is chosen and keeps the others mounted', () => {
    setNarrow(true);
    renderLayout();
    fireEvent.click(screen.getByRole('tab', { name: 'Folders' }));
    expect(screen.getByText('Left content')).toBeVisible();
    expect(screen.getByText('Right content')).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    expect(screen.getByText('Middle content')).toBeVisible();
  });

  it('returns to the editor when the content signal changes (a note was picked)', () => {
    setNarrow(true);
    const { rerender } = renderLayout({ editorSignal: 'a' });
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    expect(screen.getByText('Right content')).not.toBeVisible();
    rerender(
      <ThreePanelLayout
        leftPanel={<div>Left content</div>}
        middlePanel={<div>Middle content</div>}
        rightPanel={<div>Right content</div>}
        editorSignal="b"
      />
    );
    expect(screen.getByText('Right content')).toBeVisible();
  });
});
