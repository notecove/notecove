/**
 * NotesListPanelHeader Tests
 *
 * Tests for the sort dropdown added in Phase 5.1.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanelHeader } from '../NotesListPanelHeader';
import type { SortOption } from '../NotesListPanelUtils';

// Minimal props for rendering the header
function createProps(overrides: Record<string, unknown> = {}) {
  return {
    filteredNotesCount: 5,
    filteredTasksCount: 3,
    isSpecialFolder: false,
    viewFilter: 'all' as const,
    dateFilter: 'any' as const,
    sortOption: 'modified-desc' as SortOption,
    searchQuery: '',
    creating: false,
    searchInputRef: { current: null },
    onViewFilterChange: jest.fn(),
    onDateFilterChange: jest.fn(),
    onSortOptionChange: jest.fn(),
    onSearchChange: jest.fn(),
    onClearSearch: jest.fn(),
    onCreateNote: jest.fn(),
    onCreateTask: jest.fn(),
    ...overrides,
  };
}

describe('NotesListPanelHeader', () => {
  describe('sort dropdown', () => {
    it('should render a sort dropdown', () => {
      const props = createProps();
      render(<NotesListPanelHeader {...props} />);

      // The select element should have the "sort by" aria-label
      const sortSelect = screen.getByLabelText('sort by');
      expect(sortSelect).toBeInTheDocument();
    });

    it('should display the correct label for modified-desc (default)', () => {
      const props = createProps();
      render(<NotesListPanelHeader {...props} />);

      expect(screen.getByText('Modified (newest)')).toBeInTheDocument();
    });

    it('should display the correct label for title-asc', () => {
      const props = createProps({ sortOption: 'title-asc' });
      render(<NotesListPanelHeader {...props} />);

      expect(screen.getByText('Title (A-Z)')).toBeInTheDocument();
    });

    it('should display the correct label for manual sort', () => {
      const props = createProps({ sortOption: 'manual' });
      render(<NotesListPanelHeader {...props} />);

      expect(screen.getByText('Manual')).toBeInTheDocument();
    });

    it('should have 7 sort options available', () => {
      // The select has 7 MenuItems rendered as children.
      // We verify this by checking the rendered select contains the value
      // for each sort option when set.
      const sortOptions = [
        'modified-desc',
        'modified-asc',
        'created-desc',
        'created-asc',
        'title-asc',
        'title-desc',
        'manual',
      ] as const;

      const labels = [
        'Modified (newest)',
        'Modified (oldest)',
        'Created (newest)',
        'Created (oldest)',
        'Title (A-Z)',
        'Title (Z-A)',
        'Manual',
      ];

      for (let i = 0; i < sortOptions.length; i++) {
        const { unmount } = render(
          <NotesListPanelHeader {...createProps({ sortOption: sortOptions[i] as SortOption })} />
        );
        expect(screen.getByText(labels[i] as string)).toBeInTheDocument();
        unmount();
      }
    });

    it('should show sort dropdown for special folders', () => {
      const props = createProps({ isSpecialFolder: true });
      render(<NotesListPanelHeader {...props} />);

      expect(screen.getByLabelText('sort by')).toBeInTheDocument();
    });
  });
});
