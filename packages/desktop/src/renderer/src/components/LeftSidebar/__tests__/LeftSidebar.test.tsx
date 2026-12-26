/**
 * LeftSidebar Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { LeftSidebar } from '../LeftSidebar';

// Mock child components to isolate LeftSidebar testing
jest.mock('../../FolderPanel/FolderPanel', () => ({
  FolderPanel: () => <div data-testid="folder-panel">Folder Panel</div>,
}));

jest.mock('../../../hooks/useChatChannels', () => ({
  useChatChannels: () => ({
    channels: [],
    deletedChannels: [],
    loading: false,
    error: null,
    deleteChannel: jest.fn(),
    restoreChannel: jest.fn(),
    purgeChannel: jest.fn(),
  }),
}));

const theme = createTheme();

const defaultProps = {
  tagFilters: {} as Record<string, 'include' | 'exclude'>,
  onTagSelect: jest.fn(),
  onClearTagFilters: jest.fn(),
  selectedFolderId: null as string | null,
  onFolderSelect: jest.fn(),
};

const renderLeftSidebar = (props = {}) => {
  return render(
    <ThemeProvider theme={theme}>
      <LeftSidebar {...defaultProps} {...props} />
    </ThemeProvider>
  );
};

describe('LeftSidebar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should render FolderPanel', () => {
    renderLeftSidebar();

    expect(screen.getByTestId('folder-panel')).toBeInTheDocument();
  });

  it('should render without errors with optional props', () => {
    const { container } = renderLeftSidebar({
      onOpenSettings: jest.fn(),
      activeSdId: 'sd-1',
      onActiveSdChange: jest.fn(),
      onSectionLayoutChange: jest.fn(),
      initialSectionSizes: [25, 25, 25, 25],
    });

    expect(container).toBeTruthy();
    expect(screen.getByTestId('folder-panel')).toBeInTheDocument();
  });

  it('should not render the chat channel list when onChannelSelect is not provided', () => {
    renderLeftSidebar();
    expect(screen.queryByTestId('chat-channel-list')).not.toBeInTheDocument();
  });

  it('should render the chat channel list when onChannelSelect is provided', () => {
    renderLeftSidebar({ onChannelSelect: jest.fn() });
    expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
  });
});
