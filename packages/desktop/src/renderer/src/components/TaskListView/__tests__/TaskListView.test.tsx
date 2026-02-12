/**
 * TaskListView Component Tests
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { TaskListView } from '../TaskListView';

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid UUIDs for testing
const MOCK_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440000';

// Mock the hooks module
jest.mock('../../../hooks/useTasks', () => ({
  useProjectTasks: () => ({ tasks: [], loading: false }),
  useProjectStates: () => ({ states: [], loading: false }),
  useProjectTypes: () => ({ types: [], loading: false }),
}));

describe('TaskListView', () => {
  const defaultProps = {
    projectId: MOCK_PROJECT_ID,
    selectedTaskId: null,
    onTaskSelect: jest.fn(),
    onTaskDoubleClick: jest.fn(),
  };

  it('renders component without crashing', () => {
    render(
      <DndWrapper>
        <TaskListView {...defaultProps} />
      </DndWrapper>
    );

    // Component should render without error
    expect(true).toBe(true);
  });
});
