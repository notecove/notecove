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

  it('never renders a chat channel list (moved to the middle-pane ChannelsListPanel, gh#131 Phase 4 UI rework)', () => {
    renderLeftSidebar();
    expect(screen.queryByTestId('chat-channel-list')).not.toBeInTheDocument();
  });
});
