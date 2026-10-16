/**
 * Project config hooks - live reload on project.modified (GH #46)
 *
 * States, types and field visibility changed through the CLI server or by a
 * remote sync arrive as `project.modified` (project.onUpdated). The hooks must
 * reload on it: for their own project, and for sync-shaped payloads that carry
 * no `project` object.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useProjectStates, useProjectTypes, useProjectFieldVisibility } from '../useTasks';

type UpdatedData = { project?: { id: string }; sdId: string };

let onUpdatedCallbacks: Array<(data: UpdatedData) => void> = [];

const mockGetStates = jest.fn();
const mockGetTypes = jest.fn();
const mockGetFieldVisibility = jest.fn();

const noopSubscribe = jest.fn().mockReturnValue(() => {});

const mockOnUpdated = jest.fn().mockImplementation((cb: (data: UpdatedData) => void) => {
  onUpdatedCallbacks.push(cb);
  return () => {
    onUpdatedCallbacks = onUpdatedCallbacks.filter((c) => c !== cb);
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    project: {
      getStates: mockGetStates,
      getTypes: mockGetTypes,
      getFieldVisibility: mockGetFieldVisibility,
      onUpdated: mockOnUpdated,
      onStateAdded: noopSubscribe,
      onStateUpdated: noopSubscribe,
      onStateRemoved: noopSubscribe,
      onStatesReordered: noopSubscribe,
      onTypeAdded: noopSubscribe,
      onTypeUpdated: noopSubscribe,
      onTypeRemoved: noopSubscribe,
      onTypesReordered: noopSubscribe,
      onFieldVisibilityChanged: noopSubscribe,
    },
  },
});

const emitUpdated = (data: UpdatedData) => {
  act(() => {
    onUpdatedCallbacks.forEach((cb) => {
      cb(data);
    });
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  onUpdatedCallbacks = [];
  mockGetStates.mockResolvedValue([]);
  mockGetTypes.mockResolvedValue([]);
  mockGetFieldVisibility.mockResolvedValue({});
});

describe.each([
  ['useProjectStates', useProjectStates, mockGetStates],
  ['useProjectTypes', useProjectTypes, mockGetTypes],
  ['useProjectFieldVisibility', useProjectFieldVisibility, mockGetFieldVisibility],
] as const)('%s live reload on project.modified', (_name, useHook, loader) => {
  it('reloads when the modified project is this project', async () => {
    renderHook(() => useHook('proj-1'));
    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
    });

    emitUpdated({ project: { id: 'proj-1' }, sdId: 'sd-1' });

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  it('ignores updates to other projects', async () => {
    renderHook(() => useHook('proj-1'));
    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
    });

    emitUpdated({ project: { id: 'proj-2' }, sdId: 'sd-1' });

    // Give any (wrong) reload a chance to run
    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('reloads on a sync-shaped payload without a project object', async () => {
    renderHook(() => useHook('proj-1'));
    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
    });

    emitUpdated({ sdId: 'sd-1' });

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });
});
