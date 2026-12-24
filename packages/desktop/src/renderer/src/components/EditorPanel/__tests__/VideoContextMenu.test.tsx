/**
 * Tests for VideoContextMenu component.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { VideoContextMenu, openVideoContextMenu } from '../VideoContextMenu';
import type { VideoNodeAttrs } from '../extensions/Video';

// ── mock window.electronAPI ────────────────────────────────────────────────

const mockGetVideoPath = jest.fn<Promise<string | null>, unknown[]>();
const mockShellOpenPath = jest.fn<Promise<string>, unknown[]>();
const mockExportVideo = jest.fn<Promise<boolean>, unknown[]>();
const mockDeleteVideo = jest.fn<Promise<void>, unknown[]>();

beforeEach(() => {
  jest.clearAllMocks();
  (window as unknown as Record<string, unknown>)['electronAPI'] = {
    attachment: {
      getVideoPath: mockGetVideoPath,
      exportVideo: mockExportVideo,
      deleteVideo: mockDeleteVideo,
    },
    shell: {
      openPath: mockShellOpenPath,
    },
  };

  jest.spyOn(window, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ── helpers ────────────────────────────────────────────────────────────────

const VIDEO_ATTRS: VideoNodeAttrs = {
  attachmentId: 'att-vid-01',
  sdId: 'sd-01',
  filename: 'demo.mp4',
  width: 1920,
  height: 1080,
  duration: 120,
};

function openMenu(overrides: Partial<VideoNodeAttrs> = {}) {
  act(() => {
    openVideoContextMenu({
      mouseX: 200,
      mouseY: 200,
      attrs: { ...VIDEO_ATTRS, ...overrides },
      itemType: 'note',
      itemId: 'note-01',
      onUpdateAttrs: jest.fn(),
      onDelete: jest.fn(),
    });
  });
}

// ── menu rendering ─────────────────────────────────────────────────────────

describe('VideoContextMenu', () => {
  describe('menu items', () => {
    it('shows Export Video, Open in System Viewer, Edit Properties, Delete Video', async () => {
      render(<VideoContextMenu />);
      openMenu();

      expect(await screen.findByText('Export Video...')).toBeInTheDocument();
      expect(screen.getByText('Open in System Viewer')).toBeInTheDocument();
      expect(screen.getByText('Edit Properties...')).toBeInTheDocument();
      expect(screen.getByText('Delete Video')).toBeInTheDocument();
    });

    it('is closed initially', () => {
      render(<VideoContextMenu />);
      expect(screen.queryByText('Export Video...')).not.toBeInTheDocument();
    });

    it('closes after clicking Delete Video', async () => {
      const onDelete = jest.fn();
      render(<VideoContextMenu />);
      act(() => {
        openVideoContextMenu({
          mouseX: 200,
          mouseY: 200,
          attrs: VIDEO_ATTRS,
          itemType: 'note',
          itemId: 'note-01',
          onUpdateAttrs: jest.fn(),
          onDelete,
        });
      });

      const deleteItem = await screen.findByText('Delete Video');
      fireEvent.click(deleteItem);

      expect(onDelete).toHaveBeenCalled();
      await waitFor(() => {
        expect(screen.queryByText('Delete Video')).not.toBeInTheDocument();
      });
    });
  });

  describe('Open in System Viewer — error handling', () => {
    it('shows alert when getVideoPath returns null', async () => {
      mockGetVideoPath.mockResolvedValue(null);
      render(<VideoContextMenu />);
      openMenu();

      fireEvent.click(await screen.findByText('Open in System Viewer'));

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('not found'));
      });
      expect(mockShellOpenPath).not.toHaveBeenCalled();
    });

    it('shows alert when shell.openPath returns non-empty error string', async () => {
      mockGetVideoPath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-vid-01.mp4');
      mockShellOpenPath.mockResolvedValue('No application registered for video/mp4.');
      render(<VideoContextMenu />);
      openMenu();

      fireEvent.click(await screen.findByText('Open in System Viewer'));

      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith(
          expect.stringContaining('No application registered for video/mp4.')
        );
      });
    });

    it('does NOT show alert when shell.openPath succeeds', async () => {
      mockGetVideoPath.mockResolvedValue('/sd/notes/ab/cd/note-01/attachments/att-vid-01.mp4');
      mockShellOpenPath.mockResolvedValue('');
      render(<VideoContextMenu />);
      openMenu();

      fireEvent.click(await screen.findByText('Open in System Viewer'));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      expect(window.alert).not.toHaveBeenCalled();
    });
  });

  describe('Export Video', () => {
    it('calls exportVideo on click', async () => {
      mockExportVideo.mockResolvedValue(true);
      render(<VideoContextMenu />);
      openMenu();

      fireEvent.click(await screen.findByText('Export Video...'));

      await waitFor(() => {
        expect(mockExportVideo).toHaveBeenCalledWith('note', 'note-01', 'sd-01', 'att-vid-01');
      });
    });
  });
});
