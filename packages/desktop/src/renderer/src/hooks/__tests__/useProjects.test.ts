/**
 * useProjects Hook Tests
 *
 * Tests for project list reactivity, particularly the onReordered handler.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useProjects } from '../useTasks';
import type { ProjectCache } from '../../types/electron';

// Capture event callbacks for simulating IPC events
let onCreatedCallbacks: Array<(data: { project: ProjectCache }) => void> = [];
let onUpdatedCallbacks: Array<(data: { project: ProjectCache }) => void> = [];
let onDeletedCallbacks: Array<(data: { projectId: string }) => void> = [];
let onPurgedCallbacks: Array<(data: { projectId: string }) => void> = [];
let onReorderedCallbacks: Array<(data: { sdId: string; projectIds: string[] }) => void> = [];
let onSdUpdatedCallbacks: Array<(data: { operation: string }) => void> = [];

const mockProjectList = jest.fn();

const mockOnCreated = jest.fn().mockImplementation((cb) => {
  onCreatedCallbacks.push(cb);
  return () => {
    onCreatedCallbacks = onCreatedCallbacks.filter((c) => c !== cb);
  };
});

const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallbacks.push(cb);
  return () => {
    onUpdatedCallbacks = onUpdatedCallbacks.filter((c) => c !== cb);
  };
});

const mockOnDeleted = jest.fn().mockImplementation((cb) => {
  onDeletedCallbacks.push(cb);
  return () => {
    onDeletedCallbacks = onDeletedCallbacks.filter((c) => c !== cb);
  };
});

const mockOnPurged = jest.fn().mockImplementation((cb) => {
  onPurgedCallbacks.push(cb);
  return () => {
    onPurgedCallbacks = onPurgedCallbacks.filter((c) => c !== cb);
  };
});

const mockOnReordered = jest.fn().mockImplementation((cb) => {
  onReorderedCallbacks.push(cb);
  return () => {
    onReorderedCallbacks = onReorderedCallbacks.filter((c) => c !== cb);
  };
});

const mockSdOnUpdated = jest.fn().mockImplementation((cb) => {
  onSdUpdatedCallbacks.push(cb);
  return () => {
    onSdUpdatedCallbacks = onSdUpdatedCallbacks.filter((c) => c !== cb);
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    project: {
      list: mockProjectList,
      onCreated: mockOnCreated,
      onUpdated: mockOnUpdated,
      onDeleted: mockOnDeleted,
      onPurged: mockOnPurged,
      onReordered: mockOnReordered,
    },
    sd: {
      onUpdated: mockSdOnUpdated,
    },
  },
});

const defaultFieldVisibility = {
  slug: true,
  typeBadge: true,
  tags: true,
  folderPath: true,
  priority: true,
  modifiedTime: true,
  relationships: true,
  discussion: true,
  assignee: true,
};

function createMockProject(overrides: Partial<ProjectCache> = {}): ProjectCache {
  return {
    id: 'project-1',
    name: 'Test Project',
    description: null,
    slugPrefix: 'TEST',
    sdId: 'sd-1',
    defaultFolderId: null,
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    taskCount: 0,
    openTaskCount: 0,
    fieldVisibility: defaultFieldVisibility,
    ...overrides,
  };
}

describe('useProjects', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onCreatedCallbacks = [];
    onUpdatedCallbacks = [];
    onDeletedCallbacks = [];
    onPurgedCallbacks = [];
    onReorderedCallbacks = [];
    onSdUpdatedCallbacks = [];
    mockProjectList.mockResolvedValue([]);
  });

  it('loads projects on mount', async () => {
    const projects = [
      createMockProject({ id: 'p1', name: 'Alpha' }),
      createMockProject({ id: 'p2', name: 'Beta' }),
    ];
    mockProjectList.mockResolvedValue(projects);

    const { result } = renderHook(() => useProjects());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockProjectList).toHaveBeenCalledWith(false);
    expect(result.current.projects).toHaveLength(2);
  });

  describe('onReordered', () => {
    it('sorts projects directly using projectIds without calling list API', async () => {
      const projects = [
        createMockProject({ id: 'p1', name: 'Alpha', order: 0 }),
        createMockProject({ id: 'p2', name: 'Beta', order: 1 }),
        createMockProject({ id: 'p3', name: 'Gamma', order: 2 }),
      ];
      mockProjectList.mockResolvedValue(projects);

      const { result } = renderHook(() => useProjects());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Reset call count after initial load
      mockProjectList.mockClear();

      // Fire onReordered with reversed order
      act(() => {
        for (const cb of onReorderedCallbacks) {
          cb({ sdId: 'sd-1', projectIds: ['p3', 'p2', 'p1'] });
        }
      });

      // Should NOT have called the list API again
      expect(mockProjectList).not.toHaveBeenCalled();

      // Should have sorted projects to match projectIds order
      expect(result.current.projects[0]!.id).toBe('p3');
      expect(result.current.projects[1]!.id).toBe('p2');
      expect(result.current.projects[2]!.id).toBe('p1');
    });

    it('places projects not in projectIds at the end', async () => {
      const projects = [
        createMockProject({ id: 'p1', name: 'Alpha', order: 0 }),
        createMockProject({ id: 'p2', name: 'Beta', order: 1 }),
        createMockProject({ id: 'p3', name: 'Gamma', order: 2 }),
      ];
      mockProjectList.mockResolvedValue(projects);

      const { result } = renderHook(() => useProjects());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      mockProjectList.mockClear();

      // Only p2 and p1 in the new order — p3 not included
      act(() => {
        for (const cb of onReorderedCallbacks) {
          cb({ sdId: 'sd-1', projectIds: ['p2', 'p1'] });
        }
      });

      expect(mockProjectList).not.toHaveBeenCalled();

      expect(result.current.projects[0]!.id).toBe('p2');
      expect(result.current.projects[1]!.id).toBe('p1');
      expect(result.current.projects[2]!.id).toBe('p3');
    });

    it('preserves project data (not just IDs) after reorder', async () => {
      const projects = [
        createMockProject({ id: 'p1', name: 'Alpha', order: 0 }),
        createMockProject({ id: 'p2', name: 'Beta', order: 1 }),
      ];
      mockProjectList.mockResolvedValue(projects);

      const { result } = renderHook(() => useProjects());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      act(() => {
        for (const cb of onReorderedCallbacks) {
          cb({ sdId: 'sd-1', projectIds: ['p2', 'p1'] });
        }
      });

      expect(result.current.projects[0]!.name).toBe('Beta');
      expect(result.current.projects[1]!.name).toBe('Alpha');
    });
  });
});
