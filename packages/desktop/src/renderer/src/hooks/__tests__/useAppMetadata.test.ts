/**
 * Tests for useAppMetadata hook.
 *
 * Covers the metadata error handling fix: when getMetadata IPC throws,
 * selectedNoteSdId must become null (not stay undefined), so NoteBreadcrumb
 * exits the "loading" state rather than showing skeleton indefinitely.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { useAppMetadata } from '../useAppMetadata';

const mockGetMetadata = jest.fn();
const mockGetInfo = jest.fn();
const mockAppGetInfo = jest.fn();
const mockOnTitleUpdated = jest.fn(() => () => {});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    app: { getInfo: mockAppGetInfo },
    note: {
      getMetadata: mockGetMetadata,
      getInfo: mockGetInfo,
      onTitleUpdated: mockOnTitleUpdated,
    },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAppGetInfo.mockResolvedValue({ isDevBuild: false, profileName: '', version: '1.0.0' });
  mockOnTitleUpdated.mockReturnValue(() => {});
});

describe('useAppMetadata — metadata fetch error handling', () => {
  it('sets selectedNoteSdId to null (not undefined) when getMetadata throws', async () => {
    mockGetMetadata.mockRejectedValue(new Error('Note not found'));

    const { result } = renderHook(() => useAppMetadata('note-123', false, undefined));

    // Initially undefined (loading state)
    expect(result.current.selectedNoteSdId).toBeUndefined();

    // Wait for async fetch to complete (and fail)
    await waitFor(() => {
      expect(result.current.selectedNoteSdId).not.toBeUndefined();
    });

    // Must be null (load failed), NOT undefined (still loading)
    expect(result.current.selectedNoteSdId).toBeNull();
  });

  it('sets selectedNoteSdId to the sdId on success', async () => {
    mockGetMetadata.mockResolvedValue({
      noteId: 'note-123',
      sdId: 'sd-abc',
      title: 'My Note',
      folderId: 'folder-1',
      createdAt: 0,
      modifiedAt: 0,
      deleted: false,
      pinned: false,
    });

    const { result } = renderHook(() => useAppMetadata('note-123', false, undefined));

    await waitFor(() => {
      expect(result.current.selectedNoteSdId).toBe('sd-abc');
    });
  });
});

describe('useAppMetadata — window title', () => {
  beforeEach(() => {
    mockGetMetadata.mockResolvedValue(null);
  });

  it('titles the attachments browser with the dev prefix and profile name', async () => {
    mockAppGetInfo.mockResolvedValue({ isDevBuild: true, profileName: 'devprod', version: '1' });
    renderHook(() => useAppMetadata(null, false, undefined, true));
    await waitFor(() => {
      expect(document.title).toBe('[DEV] Attachments Browser - devprod');
    });
  });

  it('titles a normal window NoteCove with the profile name', async () => {
    mockAppGetInfo.mockResolvedValue({ isDevBuild: false, profileName: 'devprod', version: '1' });
    renderHook(() => useAppMetadata(null, false, undefined));
    await waitFor(() => {
      expect(document.title).toBe('NoteCove - devprod');
    });
  });
});
