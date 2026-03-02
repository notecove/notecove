/**
 * ProjectSettingsDialog Tests
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProjectSettingsDialog } from '../ProjectSettingsDialog';

const noop = () => {};

const mockElectronAPI = {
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
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
});

describe('ProjectSettingsDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should not render when projectId is null', () => {
    render(<ProjectSettingsDialog open={true} projectId={null} onClose={jest.fn()} />);

    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('should render ProjectSettingsPanel when open with projectId', async () => {
    render(<ProjectSettingsDialog open={true} projectId="proj-1" onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Test Project Settings')).toBeInTheDocument();
    });
  });

  it('should not be visible when open is false', () => {
    render(<ProjectSettingsDialog open={false} projectId="proj-1" onClose={jest.fn()} />);

    expect(screen.queryByText('Test Project Settings')).not.toBeInTheDocument();
  });
});
