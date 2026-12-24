/**
 * ProjectSettingsDialog Tests
 */

import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProjectSettingsDialog } from '../ProjectSettingsDialog';
import { StorageDirectoryProvider } from '../../../contexts/StorageDirectoryContext';

const noop = () => {};

const mockElectronAPI = {
  sd: {
    list: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]),
    onAdded: jest.fn().mockReturnValue(() => {}),
    onUpdated: jest.fn().mockReturnValue(() => {}),
    onRemoved: jest.fn().mockReturnValue(() => {}),
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
    listAll: jest.fn().mockResolvedValue([]),
    onUpdated: jest.fn().mockReturnValue(() => {}),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue({
      id: 'proj-1',
      name: 'Test Project',
      slugPrefix: 'TEST',
      sdId: 'sd-1',
      description: null,
      defaultFolderId: null,
      deleted: false,
    }),
    update: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
    onStateAdded: jest.fn().mockReturnValue(noop),
    onStateUpdated: jest.fn().mockReturnValue(noop),
    onStateRemoved: jest.fn().mockReturnValue(noop),
    onStatesReordered: jest.fn().mockReturnValue(noop),
    onTypeAdded: jest.fn().mockReturnValue(noop),
    onTypeUpdated: jest.fn().mockReturnValue(noop),
    onTypeRemoved: jest.fn().mockReturnValue(noop),
    onTypesReordered: jest.fn().mockReturnValue(noop),
    onPurged: jest.fn().mockReturnValue(noop),
    getFieldVisibility: jest.fn().mockResolvedValue({
      slug: true,
      typeBadge: true,
      tags: true,
      folderPath: true,
      priority: true,
      modifiedTime: true,
      relationships: true,
      discussion: true,
    }),
    setFieldVisibility: jest.fn().mockResolvedValue(undefined),
    onFieldVisibilityChanged: jest.fn().mockReturnValue(noop),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
});

describe('ProjectSettingsDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const renderWithProvider = (ui: React.ReactElement) =>
    render(<StorageDirectoryProvider>{ui}</StorageDirectoryProvider>);

  it('should not render when projectId is null', () => {
    renderWithProvider(<ProjectSettingsDialog open={true} projectId={null} onClose={jest.fn()} />);

    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('should render ProjectSettingsPanel when open with projectId', async () => {
    renderWithProvider(
      <ProjectSettingsDialog open={true} projectId="proj-1" onClose={jest.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText('Test Project Settings')).toBeInTheDocument();
    });
  });

  it('should not be visible when open is false', () => {
    renderWithProvider(
      <ProjectSettingsDialog open={false} projectId="proj-1" onClose={jest.fn()} />
    );

    expect(screen.queryByText('Test Project Settings')).not.toBeInTheDocument();
  });

  it('should show SD name in header', async () => {
    renderWithProvider(
      <ProjectSettingsDialog open={true} projectId="proj-1" onClose={jest.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText('My SD')).toBeInTheDocument();
    });
  });

  it('should show current folder display and only reveal tree picker on click', async () => {
    mockElectronAPI.folder.list.mockResolvedValueOnce([
      { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f2', name: 'Personal', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
    ]);

    renderWithProvider(
      <ProjectSettingsDialog open={true} projectId="proj-1" onClose={jest.fn()} />
    );

    // Wait for the panel to load
    await waitFor(() => {
      expect(screen.getByText('Test Project Settings')).toBeInTheDocument();
    });

    // Tree should NOT be visible before clicking
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();

    // The current folder display should be visible (project has no default folder → "None")
    const folderDisplay = await screen.findByRole('button', { name: /default folder/i });
    expect(folderDisplay).toBeInTheDocument();

    // Click to open the picker
    fireEvent.click(folderDisplay);

    // Now the tree should be visible
    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeInTheDocument();
      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    // MUI Select dropdown should NOT be present
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
