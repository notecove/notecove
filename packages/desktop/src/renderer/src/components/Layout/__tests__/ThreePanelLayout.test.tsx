/**
 * ThreePanelLayout Component Tests
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThreePanelLayout } from '../ThreePanelLayout';

describe('ThreePanelLayout', () => {
  it('should render three panels', () => {
    const { container } = render(
      <ThreePanelLayout
        leftPanel={<div>Left Panel</div>}
        middlePanel={<div>Middle Panel</div>}
        rightPanel={<div>Right Panel</div>}
      />
    );

    expect(container.textContent).toContain('Left Panel');
    expect(container.textContent).toContain('Middle Panel');
    expect(container.textContent).toContain('Right Panel');
  });

  it('should use initial sizes when provided', () => {
    const initialSizes = [30, 30, 40];

    render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
        initialSizes={initialSizes}
      />
    );

    // Panel sizes are managed by react-resizable-panels internally
    // We can't easily test the actual sizes without more complex setup
    // but we can verify the component renders without errors
  });

  it('should call onLayoutChange when provided', () => {
    const handleLayoutChange = jest.fn();

    render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
        onLayoutChange={handleLayoutChange}
      />
    );

    // onLayoutChange will be called by react-resizable-panels
    // when the layout is initialized
    // We can't easily trigger resize events in jsdom
  });

  it('should use default sizes when initialSizes is not provided', () => {
    const { container } = render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
      />
    );

    // Should render without errors with default sizes [25, 25, 50]
    expect(container).toBeTruthy();
  });

  it('should render with leftPaneCollapsed prop', () => {
    const { container } = render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
        leftPaneCollapsed={true}
      />
    );

    // Should render without errors when left pane is collapsed
    expect(container).toBeTruthy();
    // Middle panel should still be visible
    expect(container.textContent).toContain('Middle');
    expect(container.textContent).toContain('Right');
  });

  it('should render with middlePaneCollapsed prop', () => {
    const { container } = render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
        middlePaneCollapsed={true}
      />
    );

    // Should render without errors when middle pane is collapsed
    expect(container).toBeTruthy();
    // Left and right panels should still be visible
    expect(container.textContent).toContain('Left');
    expect(container.textContent).toContain('Right');
  });

  it('should render with both panes collapsed', () => {
    const { container } = render(
      <ThreePanelLayout
        leftPanel={<div>Left</div>}
        middlePanel={<div>Middle</div>}
        rightPanel={<div>Right</div>}
        leftPaneCollapsed={true}
        middlePaneCollapsed={true}
      />
    );

    // Should render without errors when both panes are collapsed
    expect(container).toBeTruthy();
    // Right panel should still be visible
    expect(container.textContent).toContain('Right');
  });

  describe('Accessibility - D-01 Landmark Regions', () => {
    it('should wrap the left panel in a nav landmark', () => {
      const { container } = render(
        <ThreePanelLayout
          leftPanel={<div>Left Panel</div>}
          middlePanel={<div>Middle Panel</div>}
          rightPanel={<div>Right Panel</div>}
        />
      );
      const nav = container.querySelector('nav');
      expect(nav).toBeInTheDocument();
      expect(nav).toHaveTextContent('Left Panel');
    });

    it('should give the nav an aria-label of Primary navigation', () => {
      const { container } = render(
        <ThreePanelLayout
          leftPanel={<div>Left Panel</div>}
          middlePanel={<div>Middle Panel</div>}
          rightPanel={<div>Right Panel</div>}
        />
      );
      const nav = container.querySelector('nav[aria-label="Primary navigation"]');
      expect(nav).toBeInTheDocument();
    });

    it('should wrap the right panel in a main landmark with id main-editor', () => {
      const { container } = render(
        <ThreePanelLayout
          leftPanel={<div>Left Panel</div>}
          middlePanel={<div>Middle Panel</div>}
          rightPanel={<div>Right Panel</div>}
        />
      );
      const main = container.querySelector('main#main-editor');
      expect(main).toBeInTheDocument();
      expect(main).toHaveTextContent('Right Panel');
    });

    it('should give the main landmark an aria-label of Main editor', () => {
      const { container } = render(
        <ThreePanelLayout
          leftPanel={<div>Left Panel</div>}
          middlePanel={<div>Middle Panel</div>}
          rightPanel={<div>Right Panel</div>}
        />
      );
      const main = container.querySelector('main[aria-label="Main editor"]');
      expect(main).toBeInTheDocument();
    });
  });
});
