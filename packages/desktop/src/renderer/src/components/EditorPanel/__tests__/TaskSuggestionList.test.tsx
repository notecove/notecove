/**
 * Tests for TaskSuggestionList component
 *
 * The suggestion list shows task results when the user types `[[T:` in the editor.
 */

import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createRef } from 'react';
import {
  TaskSuggestionList,
  type TaskSuggestionListProps,
  type TaskSuggestionListRef,
  type TaskSuggestionItem,
} from '../extensions/TaskSuggestionList';

// Sample task data for testing
const mockTasks: TaskSuggestionItem[] = [
  {
    id: '7zjn42r72k7cgzy589m7jy7f7f',
    slug: 'PROJ-abc',
    title: 'Implement user authentication',
    stateName: 'In Progress',
    stateColor: '#3B82F6',
  },
  {
    id: '8zjn42r72k7cgzy589m7jy7f8g',
    slug: 'PROJ-def',
    title: 'Add logout button',
    stateName: 'Open',
    stateColor: '#6B7280',
  },
  {
    id: '9zjn42r72k7cgzy589m7jy7f9h',
    slug: 'PROJ-ghi',
    title: 'Fix navigation bug',
    stateName: 'Done',
    stateColor: '#10B981',
  },
];

const defaultProps: TaskSuggestionListProps = {
  items: mockTasks,
  command: jest.fn(),
};

describe('TaskSuggestionList', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('should render task slugs', () => {
      render(<TaskSuggestionList {...defaultProps} />);
      expect(screen.getByText('PROJ-abc')).toBeInTheDocument();
      expect(screen.getByText('PROJ-def')).toBeInTheDocument();
      expect(screen.getByText('PROJ-ghi')).toBeInTheDocument();
    });

    it('should render task titles', () => {
      render(<TaskSuggestionList {...defaultProps} />);
      expect(screen.getByText('Implement user authentication')).toBeInTheDocument();
      expect(screen.getByText('Add logout button')).toBeInTheDocument();
      expect(screen.getByText('Fix navigation bug')).toBeInTheDocument();
    });

    it('should render state names', () => {
      render(<TaskSuggestionList {...defaultProps} />);
      expect(screen.getByText('In Progress')).toBeInTheDocument();
      expect(screen.getByText('Open')).toBeInTheDocument();
      expect(screen.getByText('Done')).toBeInTheDocument();
    });

    it('should show "No tasks found" message when items array is empty', () => {
      render(<TaskSuggestionList {...defaultProps} items={[]} />);
      expect(screen.getByText('No tasks found')).toBeInTheDocument();
    });

    it('should render first item as selected by default', () => {
      render(<TaskSuggestionList {...defaultProps} />);
      const firstItem = screen.getByText('PROJ-abc').closest('[class*="ListItemButton"]');
      expect(firstItem).toHaveClass('Mui-selected');
    });
  });

  describe('keyboard navigation', () => {
    it('should move selection down on ArrowDown', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      // Initially first item is selected
      expect(screen.getByText('PROJ-abc').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );

      // Press ArrowDown
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // Second item should now be selected
      expect(screen.getByText('PROJ-def').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );
    });

    it('should move selection up on ArrowUp', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      // Move to second item first
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // Press ArrowUp
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowUp' }) });
      });

      // First item should be selected again
      expect(screen.getByText('PROJ-abc').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );
    });

    it('should wrap selection from last to first on ArrowDown', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      // Move to last item
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // Third item should be selected
      expect(screen.getByText('PROJ-ghi').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );

      // Press ArrowDown again to wrap
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // First item should be selected
      expect(screen.getByText('PROJ-abc').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );
    });

    it('should wrap selection from first to last on ArrowUp', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      // Press ArrowUp from first item
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowUp' }) });
      });

      // Last item should be selected
      expect(screen.getByText('PROJ-ghi').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );
    });

    it('should call command with selected item on Enter', () => {
      const command = jest.fn();
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} command={command} ref={ref} />);

      // Press Enter to select first item
      ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'Enter' }) });

      expect(command).toHaveBeenCalledWith(mockTasks[0]);
    });

    it('should call command with correct item after navigation', () => {
      const command = jest.fn();
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} command={command} ref={ref} />);

      // Navigate to second item
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // Press Enter
      ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'Enter' }) });

      expect(command).toHaveBeenCalledWith(mockTasks[1]);
    });

    it('should return true for handled keys', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) })
      ).toBe(true);
      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowUp' }) })
      ).toBe(true);
      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'Enter' }) })
      ).toBe(true);
    });

    it('should return false for unhandled keys', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'Escape' }) })
      ).toBe(false);
      expect(ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'a' }) })).toBe(
        false
      );
    });

    it('should not handle keys when items array is empty', () => {
      const ref = createRef<TaskSuggestionListRef>();
      render(<TaskSuggestionList {...defaultProps} items={[]} ref={ref} />);

      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) })
      ).toBe(false);
      expect(
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'Enter' }) })
      ).toBe(false);
    });
  });

  describe('click selection', () => {
    it('should call command when item is clicked', () => {
      const command = jest.fn();
      render(<TaskSuggestionList {...defaultProps} command={command} />);

      // Click the second task
      fireEvent.click(screen.getByText('PROJ-def'));

      expect(command).toHaveBeenCalledWith(mockTasks[1]);
    });
  });

  describe('WCAG D-13: listbox ARIA', () => {
    it('should have role="listbox" on the container when items are present', () => {
      const { container } = render(<TaskSuggestionList {...defaultProps} />);
      const listbox = container.querySelector('[role="listbox"]');
      expect(listbox).toBeInTheDocument();
    });

    it('should have role="option" on each list item', () => {
      const { container } = render(<TaskSuggestionList {...defaultProps} />);
      const options = container.querySelectorAll('[role="option"]');
      expect(options).toHaveLength(mockTasks.length);
    });

    it('should have aria-selected=true on the selected item', () => {
      const { container } = render(<TaskSuggestionList {...defaultProps} />);
      const options = container.querySelectorAll('[role="option"]');
      expect(options[0]).toHaveAttribute('aria-selected', 'true');
      expect(options[1]).toHaveAttribute('aria-selected', 'false');
    });
  });

  describe('selection reset', () => {
    it('should reset selection to first item when items change', () => {
      const ref = createRef<TaskSuggestionListRef>();
      const { rerender } = render(<TaskSuggestionList {...defaultProps} ref={ref} />);

      // Navigate to second item
      act(() => {
        ref.current?.onKeyDown({ event: new KeyboardEvent('keydown', { key: 'ArrowDown' }) });
      });

      // Second item should be selected
      expect(screen.getByText('PROJ-def').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );

      // Update items (new search results)
      const newItems: TaskSuggestionItem[] = [
        {
          id: 'new-1',
          slug: 'NEW-abc',
          title: 'New task 1',
          stateName: 'Open',
          stateColor: '#6B7280',
        },
        {
          id: 'new-2',
          slug: 'NEW-def',
          title: 'New task 2',
          stateName: 'Open',
          stateColor: '#6B7280',
        },
      ];
      rerender(<TaskSuggestionList {...defaultProps} items={newItems} ref={ref} />);

      // First item of new list should be selected
      expect(screen.getByText('NEW-abc').closest('[class*="ListItemButton"]')).toHaveClass(
        'Mui-selected'
      );
    });
  });
});
