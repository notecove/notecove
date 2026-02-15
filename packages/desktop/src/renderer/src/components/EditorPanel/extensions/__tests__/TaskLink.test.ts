/**
 * Tests for TaskLink Extension
 *
 * Tests that task link decorations are properly rendered in the editor.
 * Task links use the syntax [[T:PROJECT-abc]] and display as styled chips.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskLinkExtension, clearTaskLinkCache } from '../TaskLink';

// Sample task data for testing
const TEST_TASK = {
  id: '7zjn42r72k7cgzy589m7jy7f7f',
  title: 'Test Task',
  sdId: 'test-sd',
  folderId: null,
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  projectId: 'test-project-id',
  stateId: 'open',
  priority: 3 as const,
  typeId: null,
  color: null,
  parentTaskId: null,
  position: null,
  listPosition: null,
  contentPreview: '',
  stateName: 'Open',
  stateColor: '#22C55E',
  isTerminal: false,
  typeName: null,
  childCount: 0,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'myproj',
};

const TEST_TASK_DELETED = {
  ...TEST_TASK,
  id: 'deleted123456789012345678',
  deleted: true,
};

// Mock window.electronAPI for TaskLink extension
const mockElectronAPI = {
  task: {
    getBySlug: jest.fn().mockImplementation((projectSlugPrefix: string, partialId: string) => {
      if (projectSlugPrefix === 'myproj' && partialId.startsWith('abc')) {
        return Promise.resolve({ task: TEST_TASK, exactMatch: true });
      }
      if (projectSlugPrefix === 'myproj' && partialId.startsWith('del')) {
        return Promise.resolve({ task: TEST_TASK_DELETED, exactMatch: true });
      }
      return Promise.resolve(null);
    }),
    onUpdated: jest.fn().mockReturnValue(() => {}),
    onDeleted: jest.fn().mockReturnValue(() => {}),
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

describe('TaskLink Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    clearTaskLinkCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  /**
   * Helper to count task link widget elements in the DOM
   */
  function countTaskLinkWidgets(): number {
    return editor.view.dom.querySelectorAll('.task-link').length;
  }

  /**
   * Helper to count hidden task link text elements
   */
  function countHiddenLinks(): number {
    return editor.view.dom.querySelectorAll('.task-link-hidden').length;
  }

  describe('task link detection', () => {
    it('should detect and decorate a basic task link', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>Check out [[T:myproj-abc]]</p>',
      });

      // Wait for decorations to be applied
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Should have exactly one task link widget
      expect(countTaskLinkWidgets()).toBe(1);

      // The original text should be hidden
      expect(countHiddenLinks()).toBe(1);
    });

    it('should detect multiple task links in the same paragraph', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>See [[T:myproj-abc]] and [[T:myproj-xyz]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(countTaskLinkWidgets()).toBe(2);
      expect(countHiddenLinks()).toBe(2);
    });

    it('should detect task links across multiple paragraphs', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>First [[T:myproj-abc]]</p><p>Second [[T:myproj-xyz]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(countTaskLinkWidgets()).toBe(2);
    });

    it('should NOT detect inter-note links (no T: prefix)', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>Note link [[550e8400-e29b-41d4-a716-446655440000]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(countTaskLinkWidgets()).toBe(0);
    });

    it('should handle case-insensitive T: prefix', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>Lowercase [[t:myproj-abc]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(countTaskLinkWidgets()).toBe(1);
    });
  });

  describe('task link data attributes', () => {
    it('should set data-project-slug and data-partial-id attributes', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>[[T:myproj-abc]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('data-project-slug')).toBe('myproj');
      expect(widget?.getAttribute('data-partial-id')).toBe('abc');
    });
  });

  describe('decoration stability', () => {
    it('should not duplicate widgets when typing nearby', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>text [[T:myproj-abc]]</p>',
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(countTaskLinkWidgets()).toBe(1);

      // Type some text at the beginning
      editor.commands.setTextSelection(1);
      editor.commands.insertContent('prefix ');

      await new Promise((resolve) => setTimeout(resolve, 50));

      // Should still have exactly one widget
      expect(countTaskLinkWidgets()).toBe(1);
    });
  });
});
