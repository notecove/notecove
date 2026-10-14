/**
 * useNoteSync Hook Tests
 *
 * Tests for the hook that handles note loading, synchronization, and update handling.
 * Specifically tests race condition fixes for concurrent loads and component unmounting.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { act } from 'react';
import * as Y from 'yjs';
import { useNoteSync } from '../useNoteSync';
import type { Editor } from '@tiptap/react';
import { flushPromises } from '../../../__tests__/test-utils';

// Mock the InterNoteLink module
jest.mock('../extensions/InterNoteLink', () => ({
  clearNoteTitleCache: jest.fn(),
  prefetchNoteTitles: jest.fn().mockResolvedValue(undefined),
  getNoteDisplayTextForSearch: jest.fn((_, embeddedTitle: string) => embeddedTitle),
}));

// Mock electronAPI
const mockElectronAPI = {
  note: {
    load: jest.fn().mockResolvedValue(undefined),
    loadAndGetState: jest.fn(), // Combined load+getState used in fresh-load path
    getState: jest.fn(), // Used in re-fetch path (note already loaded, Y.Doc empty)
    applyUpdate: jest.fn().mockResolvedValue(undefined),
    onUpdated: jest.fn(() => jest.fn()), // Returns cleanup function
    onExternalUpdate: jest.fn(() => jest.fn()), // Returns cleanup function
    unload: jest.fn().mockResolvedValue(undefined),
  },
};

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: mockElectronAPI,
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
});

// Helper to create mock editor
function createMockEditor(): jest.Mocked<Editor> {
  return {
    commands: {
      setContent: jest.fn(),
      setHeading: jest.fn(),
      focus: jest.fn(),
    },
    setEditable: jest.fn(),
  } as unknown as jest.Mocked<Editor>;
}

// Helper to create refs with proper types
function createRefs() {
  return {
    isLoadingRef: { current: false },
    loadedNoteIdRef: { current: null as string | null },
    updateHandlerRef: { current: null },
    pendingUpdatesRef: { current: new Set<string>() },
    syncIndicatorTimerRef: { current: null as NodeJS.Timeout | null },
    isApplyingRemoteUpdateRef: { current: false },
  };
}

describe('useNoteSync', () => {
  describe('component unmounting during async load', () => {
    it('should apply state to Y.Doc even when component unmounts during load', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };

      // Create a state update with some content
      const testDoc = new Y.Doc();
      const content = testDoc.getXmlFragment('content');
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test content');
      paragraph.insert(0, [text]);
      content.insert(0, [paragraph]);
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);

      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);

      // Render and immediately unmount during async operation
      const { unmount } = renderHook(() => useNoteSync(noteId, editor, yDoc, refs, state, {}));

      // Unmount before async operations complete
      await act(async () => {
        unmount();
        // Wait for promises to settle
        await flushPromises();
      });

      // Y.Doc should have the state applied even though component unmounted
      await waitFor(() => {
        const ydocContent = yDoc.getXmlFragment('content');
        expect(ydocContent.length).toBeGreaterThan(0);
      });

      // Editor operations should NOT have been called since component was unmounted
      expect(editor.setEditable).not.toHaveBeenCalled();
    });

    it('should clear loading state when component unmounts during load', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const setIsLoading = jest.fn();
      const state = { setIsLoading };

      // Create state update
      const testDoc = new Y.Doc();
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);
      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);

      // Render and unmount
      const { unmount } = renderHook(() => useNoteSync(noteId, editor, yDoc, refs, state, {}));

      await act(async () => {
        unmount();
        await flushPromises();
      });

      // Loading state should have been set to true initially
      expect(setIsLoading).toHaveBeenCalledWith(true);

      // And then back to false when component unmounted
      await waitFor(() => {
        expect(setIsLoading).toHaveBeenCalledWith(false);
      });
    });
  });

  describe('remounting with empty Y.Doc', () => {
    it('should refetch state when remounting with same noteId but empty Y.Doc', async () => {
      const noteId = 'test-note';
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };

      // Create state update
      const testDoc = new Y.Doc();
      const content = testDoc.getXmlFragment('content');
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test content');
      paragraph.insert(0, [text]);
      content.insert(0, [paragraph]);
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);

      // loadAndGetState is used on the first (fresh) mount.
      // getState is used on the second (re-fetch) mount because the note is already loaded
      // in the main process — only the renderer-side Y.Doc is empty.
      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);
      mockElectronAPI.note.getState.mockResolvedValue(stateUpdate);

      // First mount - load the note
      const yDoc1 = new Y.Doc();
      const { unmount } = renderHook(() => useNoteSync(noteId, editor, yDoc1, refs, state, {}));

      // Wait for load to complete
      await act(async () => {
        await flushPromises();
      });

      // Verify first load happened
      expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalledWith(noteId);

      // loadedNoteIdRef should be set
      expect(refs.loadedNoteIdRef.current).toBe(noteId);

      // Unmount
      unmount();

      // Clear mocks for second mount
      jest.clearAllMocks();

      // Second mount - fresh Y.Doc (simulates React remount with new component instance)
      const yDoc2 = new Y.Doc();
      renderHook(() => useNoteSync(noteId, editor, yDoc2, refs, state, {}));

      // Should detect empty Y.Doc and refetch
      await waitFor(() => {
        // Should have called getState again to populate the fresh Y.Doc
        expect(mockElectronAPI.note.getState).toHaveBeenCalledWith(noteId);
      });

      // Second Y.Doc should now have content
      await waitFor(() => {
        const ydocContent = yDoc2.getXmlFragment('content');
        expect(ydocContent.length).toBeGreaterThan(0);
      });
    });

    it('should not reload if Y.Doc already has content', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };

      // Pre-populate Y.Doc
      const content = yDoc.getXmlFragment('content');
      const paragraph = new Y.XmlElement('paragraph');
      content.insert(0, [paragraph]);

      // Mark as already loaded
      refs.loadedNoteIdRef.current = noteId;

      // Mount
      renderHook(() => useNoteSync(noteId, editor, yDoc, refs, state, {}));

      // Should NOT call load or getState since Y.Doc already has content
      await act(async () => {
        await flushPromises();
      });

      expect(mockElectronAPI.note.loadAndGetState).not.toHaveBeenCalled();
      expect(mockElectronAPI.note.getState).not.toHaveBeenCalled();
    });
  });

  describe('normal loading flow', () => {
    it('should complete full loading sequence for new note', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const onNoteLoaded = jest.fn();
      const state = { setIsLoading: jest.fn() };

      // Create state update
      const testDoc = new Y.Doc();
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);
      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);

      renderHook(() =>
        useNoteSync(noteId, editor, yDoc, refs, state, {
          onNoteLoaded,
          readOnly: false,
        })
      );

      // Wait for async operations
      await waitFor(() => {
        expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalledWith(noteId);
      });

      // Should set editor as editable
      await waitFor(() => {
        expect(editor.setEditable).toHaveBeenCalledWith(true);
      });

      // Should call onNoteLoaded callback
      await waitFor(() => {
        expect(onNoteLoaded).toHaveBeenCalled();
      });

      // Loading state should be cleared
      await waitFor(() => {
        expect(state.setIsLoading).toHaveBeenCalledWith(false);
      });

      // loadedNoteIdRef should be set
      expect(refs.loadedNoteIdRef.current).toBe(noteId);
    });

    it('should handle newly created notes with H1 formatting', async () => {
      const noteId = 'new-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };

      const testDoc = new Y.Doc();
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);
      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);

      renderHook(() =>
        useNoteSync(noteId, editor, yDoc, refs, state, {
          isNewlyCreated: true,
        })
      );

      // Wait for load
      await waitFor(() => {
        expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalled();
      });

      // Should set empty content and H1 heading for new notes
      await waitFor(() => {
        expect(editor.commands.setContent).toHaveBeenCalledWith('');
        expect(editor.commands.setHeading).toHaveBeenCalledWith({ level: 1 });
      });
    });
  });

  describe('focus on newly created notes', () => {
    it('should call focus("start") when isNewlyCreated on fresh load', async () => {
      const noteId = 'new-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const onNoteLoaded = jest.fn();
      const state = { setIsLoading: jest.fn() };

      const testDoc = new Y.Doc();
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);
      mockElectronAPI.note.loadAndGetState.mockResolvedValue(stateUpdate);

      renderHook(() =>
        useNoteSync(noteId, editor, yDoc, refs, state, {
          isNewlyCreated: true,
          onNoteLoaded,
        })
      );

      // Wait for load and content setup
      await waitFor(() => {
        expect(editor.commands.setHeading).toHaveBeenCalledWith({ level: 1 });
      });

      // Should focus at start for newly created notes
      await waitFor(() => {
        expect(editor.commands.focus).toHaveBeenCalledWith('start');
      });
    });

    it('should call focus("start") when isNewlyCreated and note already loaded (StrictMode)', async () => {
      const noteId = 'new-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const onNoteLoaded = jest.fn();
      const state = { setIsLoading: jest.fn() };

      // Pre-populate Y.Doc (simulates first mount having loaded state)
      const content = yDoc.getXmlFragment('content');
      const paragraph = new Y.XmlElement('paragraph');
      content.insert(0, [paragraph]);

      // Pre-set loadedNoteIdRef (simulates first mount having completed)
      refs.loadedNoteIdRef.current = noteId;

      renderHook(() =>
        useNoteSync(noteId, editor, yDoc, refs, state, {
          isNewlyCreated: true,
          onNoteLoaded,
        })
      );

      // Wait for focus — the "already loaded" path should still focus for new notes
      await waitFor(() => {
        expect(editor.commands.focus).toHaveBeenCalledWith('start');
      });

      // Should also notify parent
      await waitFor(() => {
        expect(onNoteLoaded).toHaveBeenCalled();
      });
    });

    it('should call focus("start") when isNewlyCreated and note already loaded but Y.Doc empty (StrictMode re-fetch)', async () => {
      const noteId = 'new-note';
      const yDoc = new Y.Doc(); // Empty Y.Doc
      const editor = createMockEditor();
      const refs = createRefs();
      const onNoteLoaded = jest.fn();
      const state = { setIsLoading: jest.fn() };

      // Pre-set loadedNoteIdRef (simulates first mount having set it)
      refs.loadedNoteIdRef.current = noteId;

      // Mock getState for re-fetch path
      const testDoc = new Y.Doc();
      const stateUpdate = Y.encodeStateAsUpdate(testDoc);
      mockElectronAPI.note.getState.mockResolvedValue(stateUpdate);

      renderHook(() =>
        useNoteSync(noteId, editor, yDoc, refs, state, {
          isNewlyCreated: true,
          onNoteLoaded,
        })
      );

      // Should re-fetch state since Y.Doc is empty
      await waitFor(() => {
        expect(mockElectronAPI.note.getState).toHaveBeenCalledWith(noteId);
      });

      // Should focus at start for newly created notes even on re-fetch
      await waitFor(() => {
        expect(editor.commands.focus).toHaveBeenCalledWith('start');
      });

      // Should also notify parent
      await waitFor(() => {
        expect(onNoteLoaded).toHaveBeenCalled();
      });
    });
  });

  describe('cleanup', () => {
    it('should unload note on unmount', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };

      mockElectronAPI.note.loadAndGetState.mockResolvedValue(Y.encodeStateAsUpdate(new Y.Doc()));

      const { unmount } = renderHook(() => useNoteSync(noteId, editor, yDoc, refs, state, {}));

      // Wait for load
      await waitFor(() => {
        expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalled();
      });

      // Unmount
      unmount();

      // Should call unload
      expect(mockElectronAPI.note.unload).toHaveBeenCalledWith(noteId);
    });
  });
  describe('remote update notification', () => {
    it('calls onRemoteUpdateApplied after a remote note:updated is applied, with the flag cleared and content applied', async () => {
      const noteId = 'test-note';
      const yDoc = new Y.Doc();
      const editor = createMockEditor();
      const refs = createRefs();
      const state = { setIsLoading: jest.fn() };
      const seen: { flag: boolean; length: number }[] = [];
      const onRemoteUpdateApplied = jest.fn(() => {
        seen.push({
          flag: refs.isApplyingRemoteUpdateRef.current,
          length: yDoc.getXmlFragment('content').length,
        });
      });

      mockElectronAPI.note.loadAndGetState.mockResolvedValue(Y.encodeStateAsUpdate(new Y.Doc()));
      let handler: ((id: string, update: Uint8Array) => void) | undefined;
      mockElectronAPI.note.onUpdated.mockImplementation(((
        h: (id: string, update: Uint8Array) => void
      ) => {
        handler = h;
        return jest.fn();
      }) as never);

      renderHook(() => useNoteSync(noteId, editor, yDoc, refs, state, { onRemoteUpdateApplied }));
      await act(async () => {
        await flushPromises();
      });
      expect(handler).toBeDefined();

      // Remote write adds a paragraph
      const remote = new Y.Doc();
      const paragraph = new Y.XmlElement('paragraph');
      remote.getXmlFragment('content').insert(0, [paragraph]);
      act(() => {
        handler?.(noteId, Y.encodeStateAsUpdate(remote));
      });

      expect(onRemoteUpdateApplied).toHaveBeenCalledTimes(1);
      expect(seen[0]).toEqual({ flag: false, length: 1 });
    });
  });
});
