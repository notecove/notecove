/**
 * Tests for note-init module
 *
 * Tests the welcome note initialization, especially secure mode
 * for paranoid profiles.
 */

import * as path from 'path';
import * as Y from 'yjs';
import { populateWelcomeContent, ensureDefaultNote } from '../note-init';
import * as fs from 'fs/promises';

// Mock the app module for getResourcePath
// __dirname is src/main/__tests__, go up 3 levels to package root
jest.mock('electron', () => ({
  app: {
    getAppPath: () => path.resolve(__dirname, '..', '..', '..'),
    isPackaged: false,
  },
}));

// Mock fs/promises for note discovery and activity log tests
jest.mock('fs/promises', () => {
  const actual = jest.requireActual('fs/promises');
  return {
    ...actual,
    readdir: jest.fn(actual.readdir),
    readFile: actual.readFile,
    stat: jest.fn().mockResolvedValue({ isDirectory: () => true }),
  };
});

describe('note-init', () => {
  describe('populateWelcomeContent', () => {
    /**
     * Helper to extract all node types from a Y.XmlFragment
     */
    function extractNodeTypes(fragment: Y.XmlFragment): string[] {
      const types: string[] = [];

      function traverse(node: Y.XmlFragment | Y.XmlElement | Y.XmlText): void {
        if (node instanceof Y.XmlElement) {
          types.push(node.nodeName);
          // Traverse children
          for (let i = 0; i < node.length; i++) {
            const child = node.get(i);
            if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
              traverse(child);
            }
          }
        } else if (node instanceof Y.XmlFragment) {
          // Traverse fragment children
          for (let i = 0; i < node.length; i++) {
            const child = node.get(i);
            if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
              traverse(child);
            }
          }
        }
      }

      traverse(fragment);
      return types;
    }

    /**
     * Helper to check if any links have displayMode set
     */
    function hasLinksWithDisplayMode(fragment: Y.XmlFragment): boolean {
      let hasDisplayMode = false;

      function traverse(node: Y.XmlFragment | Y.XmlElement | Y.XmlText): void {
        if (node instanceof Y.XmlElement) {
          // Check for link marks on text nodes
          const attrs = node.getAttributes();
          if (attrs['displayMode'] === 'chip' || attrs['displayMode'] === 'unfurl') {
            hasDisplayMode = true;
          }

          // Traverse children
          for (let i = 0; i < node.length; i++) {
            const child = node.get(i);
            if (child instanceof Y.XmlElement) {
              traverse(child);
            } else if (child instanceof Y.XmlText) {
              // Check marks on text
              const delta = child.toDelta();
              for (const op of delta) {
                if (
                  op.attributes?.link?.displayMode === 'chip' ||
                  op.attributes?.link?.displayMode === 'unfurl'
                ) {
                  hasDisplayMode = true;
                }
              }
            }
          }
        } else if (node instanceof Y.XmlFragment) {
          for (let i = 0; i < node.length; i++) {
            const child = node.get(i);
            if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
              traverse(child);
            }
          }
        }
      }

      traverse(fragment);
      return hasDisplayMode;
    }

    it('should load welcome content in normal mode with display modes preserved', async () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');

      await populateWelcomeContent(fragment, false);

      // Should have content
      expect(fragment.length).toBeGreaterThan(0);

      // Should have chip/unfurl display modes (the welcome.md has them)
      // Note: The welcome.md has {.chip} and {.unfurl} links
      const hasDisplayModes = hasLinksWithDisplayMode(fragment);
      expect(hasDisplayModes).toBe(true);
    });

    it('should load welcome content in secure mode without chip/unfurl display modes', async () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');

      await populateWelcomeContent(fragment, true);

      // Should have content
      expect(fragment.length).toBeGreaterThan(0);

      // Should NOT have chip/unfurl display modes (secure mode strips them)
      const hasDisplayModes = hasLinksWithDisplayMode(fragment);
      expect(hasDisplayModes).toBe(false);
    });

    it('should not create oembedUnfurl block nodes in secure mode', async () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');

      await populateWelcomeContent(fragment, true);

      // Should have content
      expect(fragment.length).toBeGreaterThan(0);

      // Should NOT have oembedUnfurl nodes (secure mode prevents them)
      const nodeTypes = extractNodeTypes(fragment);
      expect(nodeTypes).not.toContain('oembedUnfurl');
    });

    it('should create oembedUnfurl block nodes in normal mode', async () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');

      await populateWelcomeContent(fragment, false);

      // Should have content
      expect(fragment.length).toBeGreaterThan(0);

      // Should have oembedUnfurl nodes (normal mode preserves them)
      // The welcome.md has a {.unfurl} link that creates this node
      const nodeTypes = extractNodeTypes(fragment);
      expect(nodeTypes).toContain('oembedUnfurl');
    });
  });

  describe('ensureDefaultNote', () => {
    const mockReaddir = fs.readdir as jest.MockedFunction<typeof fs.readdir>;

    function createMockDb() {
      return {
        getAllStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', path: '/tmp/test-sd' }]),
        getActiveStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', path: '/tmp/test-sd' }),
        getActiveNotes: jest.fn().mockResolvedValue([]),
        getState: jest.fn().mockResolvedValue(null),
        setState: jest.fn().mockResolvedValue(undefined),
        getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', path: '/tmp/test-sd' }),
        upsertNote: jest.fn().mockResolvedValue(undefined),
      };
    }

    function createMockCrdtMgr() {
      const mockDoc = new Y.Doc();
      return {
        loadNote: jest.fn().mockResolvedValue(undefined),
        getNoteDoc: jest.fn().mockReturnValue({
          initializeNote: jest.fn(),
        }),
        getDocument: jest.fn().mockReturnValue(mockDoc),
      };
    }

    it('should load note from disk instead of creating welcome note when CRDT files exist', async () => {
      const db = createMockDb();
      const crdtMgr = createMockCrdtMgr();

      // No notes in SQL yet
      db.getActiveNotes.mockResolvedValue([]);

      // Note directories exist on disk (sharded: notes/n/o/note-abc/)
      // The scanNotesDirectory function reads the fs — mock readdir calls for the scan
      // First call: top-level entries (shard dirs)
      mockReaddir.mockResolvedValueOnce(['n'] as unknown as Awaited<ReturnType<typeof fs.readdir>>);
      // Second call: second-level shard
      mockReaddir.mockResolvedValueOnce(['o'] as unknown as Awaited<ReturnType<typeof fs.readdir>>);
      // Third call: actual note dirs
      mockReaddir.mockResolvedValueOnce(['note-abc'] as unknown as Awaited<
        ReturnType<typeof fs.readdir>
      >);

      await ensureDefaultNote(db as never, crdtMgr as never, 'my-instance-001', 'local');

      // Should load the existing note from disk, not create a new welcome note
      expect(crdtMgr.loadNote).toHaveBeenCalledWith('note-abc', expect.any(String));
      expect(db.upsertNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-abc' }));
      expect(db.setState).toHaveBeenCalledWith('selectedNoteId', 'note-abc');
    });

    it('should create welcome note when no other instances exist', async () => {
      const db = createMockDb();
      const crdtMgr = createMockCrdtMgr();

      // No other instance activity logs
      mockReaddir.mockRejectedValueOnce(new Error('ENOENT'));

      // No notes exist
      db.getActiveNotes.mockResolvedValue([]);

      await ensureDefaultNote(db as never, crdtMgr as never, 'my-instance-001', 'local');

      // Should have created a welcome note
      expect(crdtMgr.loadNote).toHaveBeenCalled();
      expect(db.upsertNote).toHaveBeenCalled();
    });

    it('should select existing note when notes already exist', async () => {
      const db = createMockDb();
      const crdtMgr = createMockCrdtMgr();

      // Notes already exist
      db.getActiveNotes.mockResolvedValue([{ id: 'note-1', title: 'Existing Note' }]);

      await ensureDefaultNote(db as never, crdtMgr as never, 'my-instance-001', 'local');

      // Should NOT create a welcome note, but should select the existing one
      expect(crdtMgr.loadNote).not.toHaveBeenCalled();
      expect(db.upsertNote).not.toHaveBeenCalled();
      expect(db.setState).toHaveBeenCalledWith('selectedNoteId', 'note-1');
    });
  });
});
