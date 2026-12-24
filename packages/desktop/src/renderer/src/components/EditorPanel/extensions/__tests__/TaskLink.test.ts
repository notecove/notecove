/**
 * Tests for TaskLink Extension
 *
 * Tests that task link decorations are properly rendered in the editor.
 * Task links use the syntax [[T:fullTaskId|Title Text]] and display as styled chips.
 */

import { Editor } from '@tiptap/core';
import { ReactRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

// TaskLink.ts mounts the unfurl card via ReactRenderer, which only actually renders
// React content into the DOM when the editor is wrapped in @tiptap/react's
// <EditorContent> (it registers with `editor.contentComponent`). These tests use a
// plain @tiptap/core Editor with no React host, matching this file's existing
// convention (the Suggestion popup's ReactRenderer usage is likewise never exercised
// for rendered content here), so we mock ReactRenderer to verify TaskLink.ts's own
// wiring — the props/lifecycle calls it makes — rather than React's render output.
// Actual rendered card content is covered by Playwright e2e tests (plan Step 7).
jest.mock('@tiptap/react', () => {
  const actual = jest.requireActual('@tiptap/react');
  const MockReactRenderer = jest
    .fn()
    .mockImplementation((component: unknown, options: { props?: Record<string, unknown> }) => {
      const element = document.createElement('div');
      element.classList.add('react-renderer');
      return {
        component,
        props: options.props ?? {},
        element,
        destroy: jest.fn(),
        updateProps: jest.fn(),
      };
    });
  return { ...actual, ReactRenderer: MockReactRenderer };
});
import {
  TaskLinkExtension,
  clearTaskLinkCache,
  findTaskLinkMatch,
  findTaskLinkEndingAt,
  findTaskLinkStartingAt,
  isTaskLinkUnfurled,
  getUnfurledTaskLinkRanges,
  findAllTaskLinkRanges,
} from '../TaskLink';
import { CollapsibleHeading } from '../CollapsibleHeading';
import { CollapseDecorations } from '../CollapseDecorations';
import { waitForCondition, flushPromises } from '../../../../__tests__/test-utils';

// Full-length task IDs (22-26 char base32)
const TASK_ID_1 = '7zjn42r72k7cgzy589m7jy7f7f';
const TASK_ID_2 = 'abc123def456ghi789jkl012';
const TASK_ID_DELETED = 'deleted456789012345678901';

// Sample task data for testing
const TEST_TASK = {
  id: TASK_ID_1,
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
  folderListPosition: null,

  assigneeId: null,
  contentPreview: '',
  stateName: 'Open',
  stateColor: '#22C55E',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'myproj',
};

const TEST_TASK_DELETED = {
  ...TEST_TASK,
  id: TASK_ID_DELETED,
  deleted: true,
};

// Mock window.electronAPI for TaskLink extension
// Near-miss task ID (27 chars — original bug)
const NEAR_MISS_TASK_ID = 'rd811a679g0r4dtpa6b7rxdsnag';

// The default task.get dispatcher, keyed by taskId. Restored after any describe block
// overrides it wholesale (e.g. with a single-return mockImplementation), so that override
// can't leak into later tests that rely on per-taskId responses.
//
// Returns a fresh copy each time, not the shared TEST_TASK/TEST_TASK_DELETED constants
// themselves - code under test (e.g. the project-state-color-update handler) mutates the
// cached task object in place, which would otherwise permanently pollute these module-level
// constants for every later test in the file.
function defaultTaskGetImpl(taskId: string): Promise<typeof TEST_TASK | null> {
  if (taskId === TASK_ID_1) {
    return Promise.resolve({ ...TEST_TASK });
  }
  if (taskId === TASK_ID_DELETED) {
    return Promise.resolve({ ...TEST_TASK_DELETED });
  }
  return Promise.resolve(null);
}

const mockElectronAPI = {
  task: {
    get: jest.fn().mockImplementation(defaultTaskGetImpl),
    findByIdPrefix: jest.fn().mockImplementation((partialId: string) => {
      // Simulate prefix match: "rd81" prefix matches TEST_TASK_1 for testing
      if (partialId.startsWith('rd81')) {
        return Promise.resolve([TEST_TASK]);
      }
      return Promise.resolve([]);
    }),
    onUpdated: jest.fn().mockReturnValue(() => {}),
    onDeleted: jest.fn().mockReturnValue(() => {}),
    onStateChanged: jest.fn().mockReturnValue(() => {}),
  },
  project: {
    onStateUpdated: jest.fn().mockReturnValue(() => {}),
    openWindowWithTask: jest.fn().mockResolvedValue(undefined),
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
        content: `<p>Check out [[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      // Wait for decorations to be applied
      await waitForCondition(() => countTaskLinkWidgets() === 1);

      // Should have exactly one task link widget
      expect(countTaskLinkWidgets()).toBe(1);

      // The original text should be hidden
      expect(countHiddenLinks()).toBe(1);
    });

    it('should detect multiple task links in the same paragraph', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See [[T:${TASK_ID_1}|Task One]] and [[T:${TASK_ID_2}|Task Two]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 2);

      expect(countTaskLinkWidgets()).toBe(2);
      expect(countHiddenLinks()).toBe(2);
    });

    it('should detect task links across multiple paragraphs', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>First [[T:${TASK_ID_1}|Task One]]</p><p>Second [[T:${TASK_ID_2}|Task Two]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 2);

      expect(countTaskLinkWidgets()).toBe(2);
    });

    it('should NOT detect inter-note links (no T: prefix)', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>Note link [[550e8400-e29b-41d4-a716-446655440000|My Note]]</p>',
      });

      await flushPromises();

      expect(countTaskLinkWidgets()).toBe(0);
    });

    it('should handle case-insensitive T: prefix', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>Lowercase [[t:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      expect(countTaskLinkWidgets()).toBe(1);
    });
  });

  describe('task link with inline code in the title', () => {
    it('should decorate a link whose title is split across text nodes by a code mark', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See [[T:${TASK_ID_2}|Review: <code>meta tag --from</code> moves ownership]] ok</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      expect(countTaskLinkWidgets()).toBe(1);
      expect(countHiddenLinks()).toBeGreaterThanOrEqual(1);
    });

    it('should render the code-marked part of the title as code in the chip', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_2}|Review: <code>meta tag --from</code> moves ownership]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      const chip = editor.view.dom.querySelector('.task-link');
      expect(chip?.querySelector('code')?.textContent).toBe('meta tag --from');
      expect(chip?.textContent).toContain('Review: meta tag --from moves ownership');
    });
  });

  describe('task link data attributes', () => {
    it('should set data-task-id attribute', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('data-task-id')).toBe(TASK_ID_1);
    });
  });

  describe('keyboard accessibility', () => {
    it('should have tabindex="0" for keyboard focus', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('tabindex')).toBe('0');
    });

    it('should have role="link" for screen readers', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget?.getAttribute('role')).toBe('link');
    });
  });

  describe('project state color updates', () => {
    it('should update cached task data when project state color changes', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>Check out [[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      // Wait for the fetch to fire and resolve
      await waitForCondition(() => mockElectronAPI.task.get.mock.calls.length > 0);
      await flushPromises();

      // Verify the onStateUpdated subscription was registered
      expect(mockElectronAPI.project.onStateUpdated).toHaveBeenCalled();
      const stateUpdatedCallback = mockElectronAPI.project.onStateUpdated.mock.calls[0][0];

      // Simulate a project state color change
      stateUpdatedCallback({
        projectId: 'test-project-id',
        state: { id: 'open', name: 'Active', color: '#FF0000', order: 0, isTerminal: false },
        updates: { color: '#FF0000', name: 'Active' },
      });

      // Wait for re-decoration — the widget should now show 'Active' (updated state name)
      await waitForCondition(() => {
        const w = editor.view.dom.querySelector('.task-link');
        return w !== null && w.textContent !== null && w.textContent.includes('Active');
      });

      const widget = editor.view.dom.querySelector('.task-link') as HTMLElement;
      expect(widget.textContent).toContain('Active');
      // jsdom normalizes inline color values to rgb(); accept either form
      expect(['#ff0000', 'rgb(255, 0, 0)']).toContain(widget.style.borderColor);
    });

    it('should not update tasks with a different stateId', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>Check out [[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      // Wait for fetch to fire
      await waitForCondition(() => mockElectronAPI.task.get.mock.calls.length > 0);
      await flushPromises();

      const stateUpdatedCallback = mockElectronAPI.project.onStateUpdated.mock.calls[0][0];

      // Simulate a color change for a DIFFERENT state (not 'open')
      stateUpdatedCallback({
        projectId: 'test-project-id',
        state: { id: 'closed', name: 'Closed', color: '#999999', order: 1, isTerminal: true },
        updates: { color: '#999999' },
      });

      await flushPromises();

      // Widget should NOT show 'Closed' — it should remain unchanged
      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget!.textContent).not.toContain('Closed');
    });
  });

  describe('decoration stability', () => {
    it('should not duplicate widgets when typing nearby', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>text [[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => countTaskLinkWidgets() === 1);
      expect(countTaskLinkWidgets()).toBe(1);

      // Type some text at the beginning
      editor.commands.setTextSelection(1);
      editor.commands.insertContent('prefix ');

      await waitForCondition(() => countTaskLinkWidgets() === 1);

      // Should still have exactly one widget
      expect(countTaskLinkWidgets()).toBe(1);
    });
  });

  describe('task data fetching', () => {
    it('should fetch task data using full taskId via task.get()', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => mockElectronAPI.task.get.mock.calls.length > 0);

      // Should have called task.get with the full taskId
      expect(mockElectronAPI.task.get).toHaveBeenCalledWith(TASK_ID_1);
    });

    it('should leave the loading state when the task is in the initial content', async () => {
      // The plugin computes its first decorations before the view exists, so the
      // fetch result must still trigger a re-render once it arrives.
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });

      await waitForCondition(() => editor.view.dom.querySelector('.task-link-loading') === null);

      const widget = editor.view.dom.querySelector('.task-link');
      expect(widget).not.toBeNull();
      expect(widget?.classList.contains('task-link-loading')).toBe(false);
    });

    it('should not throw when the editor is destroyed before the fetch resolves', async () => {
      let resolveTask: (task: typeof TEST_TASK) => void = () => undefined;
      mockElectronAPI.task.get.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveTask = resolve;
          })
      );

      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });
      editor.destroy();

      resolveTask(TEST_TASK);
      await flushPromises();
      // Reaching here without an unhandled error is the assertion
      expect(mockElectronAPI.task.get).toHaveBeenCalledWith(TASK_ID_1);
    });
  });
});

/**
 * Tests for task link autocomplete trigger detection
 */
describe('findTaskLinkMatch', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  /**
   * Helper to get the suggestion match from the current cursor position
   */
  function getSuggestionMatch(): ReturnType<typeof findTaskLinkMatch> {
    const { state } = editor;
    const { selection } = state;
    const $position = state.doc.resolve(selection.from);
    return findTaskLinkMatch($position);
  }

  describe('trigger detection', () => {
    it('should match [[T: at cursor position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[T:</p>',
      });
      // Position cursor at end of text
      editor.commands.setTextSelection(5);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('');
      expect(match?.range.from).toBe(1);
      expect(match?.range.to).toBe(5);
    });

    it('should match [[t: (lowercase) at cursor position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[t:</p>',
      });
      editor.commands.setTextSelection(5);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('');
    });

    it('should include query text after [[T:', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[T:my</p>',
      });
      editor.commands.setTextSelection(7);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('my');
    });

    it('should include full query with hyphens', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[T:proj-ab</p>',
      });
      editor.commands.setTextSelection(12);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('proj-ab');
    });

    it('should match with preceding text', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>See task [[T:proj</p>',
      });
      editor.commands.setTextSelection(18);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      expect(match?.query).toBe('proj');
      expect(match?.range.from).toBe(10); // Position of [[
    });
  });

  describe('non-matches', () => {
    it('should NOT match [[ without T:', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[query</p>',
      });
      editor.commands.setTextSelection(8);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match [[T without colon', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[Tquery</p>',
      });
      editor.commands.setTextSelection(9);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match completed [[T:xxx|title]] (with closing brackets)', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });
      // Position cursor after the ]]
      const endPos = 5 + TASK_ID_1.length + '|Test Task]]'.length;
      editor.commands.setTextSelection(endPos);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match [[: without T', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>[[:query</p>',
      });
      editor.commands.setTextSelection(9);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match empty content', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p></p>',
      });

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });

    it('should NOT match when cursor sits inside an already-complete [[T:xxx|title]] link', () => {
      // Regression: the raw [[T:...]] syntax remains in the document (just visually hidden)
      // once a task link is unfurled. A later selection change (e.g. a focus/blur cycle from
      // switching UI panes) can place the cursor mid-link, which must not reopen autocomplete.
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
      });
      // Position cursor in the middle of the link text, well before the closing ]]
      const midPos = 1 + '[[T:'.length + 3;
      editor.commands.setTextSelection(midPos);

      const match = getSuggestionMatch();
      expect(match).toBeNull();
    });
  });

  describe('range calculation', () => {
    it('should return correct range for replacement', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>before [[T:q after</p>',
      });
      // Position cursor after [[T:q
      editor.commands.setTextSelection(13);

      const match = getSuggestionMatch();
      expect(match).not.toBeNull();
      // Range should span from [[ to cursor
      expect(match?.range.from).toBe(8); // Position of [[
      expect(match?.range.to).toBe(13); // Cursor position
    });
  });
});

/**
 * Tests for task link find helpers (used for keyboard handling)
 */
describe('TaskLink find helpers', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  const linkText = `[[T:${TASK_ID_1}|Test Task]]`;

  describe('findTaskLinkEndingAt', () => {
    it('should find a task link ending at the given position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>foo ${linkText}</p>`,
      });

      // "foo " is 4 chars, link starts at pos 5, ends at 5 + linkText.length
      const result = findTaskLinkEndingAt(editor.state.doc, 5 + linkText.length);

      expect(result).not.toBeNull();
      expect(result!.from).toBe(5);
      expect(result!.to).toBe(5 + linkText.length);
    });

    it('should return null when no task link ends at position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>foo bar</p>',
      });

      const result = findTaskLinkEndingAt(editor.state.doc, 4);
      expect(result).toBeNull();
    });

    it('should not match note links (no T: prefix)', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>foo [[550e8400-e29b-41d4-a716-446655440000|Note]]</p>',
      });

      const noteLink = '[[550e8400-e29b-41d4-a716-446655440000|Note]]';
      const result = findTaskLinkEndingAt(editor.state.doc, 5 + noteLink.length);
      expect(result).toBeNull();
    });
  });

  describe('findTaskLinkStartingAt', () => {
    it('should find a task link starting at the given position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: `<p>foo ${linkText}</p>`,
      });

      const result = findTaskLinkStartingAt(editor.state.doc, 5);

      expect(result).not.toBeNull();
      expect(result!.from).toBe(5);
      expect(result!.to).toBe(5 + linkText.length);
    });

    it('should return null when no task link starts at position', () => {
      editor = new Editor({
        extensions: [StarterKit],
        content: '<p>foo bar</p>',
      });

      const result = findTaskLinkStartingAt(editor.state.doc, 1);
      expect(result).toBeNull();
    });
  });
});

/**
 * Tests for TaskLink keyboard handling (atomic backspace/delete/arrow)
 */
describe('TaskLink Keyboard Handling', () => {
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

  const linkText = `[[T:${TASK_ID_1}|Test Task]]`;

  function getSelection() {
    const { selection } = editor.state;
    return { from: selection.from, to: selection.to, empty: selection.empty };
  }

  function pressBackspace() {
    const event = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressDelete() {
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressLeft() {
    const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  function pressRight() {
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    editor.view.dom.dispatchEvent(event);
  }

  describe('Link split across nodes by inline code', () => {
    const splitHtml = `<p>foo [[T:${TASK_ID_1}|Review <code>meta tag</code> now]]</p>`;
    const splitLinkLength = `[[T:${TASK_ID_1}|Review meta tag now]]`.length;
    const linkEnd = 5 + splitLinkLength;

    function makeSplitEditor(): void {
      editor = new Editor({ extensions: [StarterKit, TaskLinkExtension], content: splitHtml });
    }

    it('should select the whole link on Backspace after ]]', () => {
      makeSplitEditor();
      editor.commands.setTextSelection(linkEnd);

      pressBackspace();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(linkEnd);
    });

    it('should select the whole link on Delete before [[', () => {
      makeSplitEditor();
      editor.commands.setTextSelection(5);

      pressDelete();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(linkEnd);
    });

    it('should skip over the link with Left and Right arrows', () => {
      makeSplitEditor();
      editor.commands.setTextSelection(linkEnd);
      pressLeft();
      expect(getSelection().from).toBe(5);

      editor.commands.setTextSelection(5);
      pressRight();
      expect(getSelection().from).toBe(linkEnd);
    });
  });

  describe('Backspace behavior', () => {
    it('should select the task link when cursor is immediately after ]]', () => {
      // "foo " (4 chars) + linkText
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      pressBackspace();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(linkEnd);
    });

    it('should delete task link when pressed twice (select then delete)', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      // First backspace selects
      pressBackspace();
      expect(getSelection().empty).toBe(false);

      // Second backspace deletes
      pressBackspace();

      // Verify the link text is gone
      const text = editor.state.doc.textContent;
      expect(text).toBe('foo ');
    });

    it('should not interfere when not after a task link', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>foo bar</p>',
      });

      editor.commands.setTextSelection(4); // After "foo"

      // Verify no task link is found at this position
      const linkRange = findTaskLinkEndingAt(editor.state.doc, 4);
      expect(linkRange).toBeNull();

      // Our handler returns false, allowing default behavior
      // (jsdom doesn't actually perform the deletion)
    });
  });

  describe('Delete behavior', () => {
    it('should select the task link when cursor is immediately before [[', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      editor.commands.setTextSelection(5); // Before [[

      pressDelete();

      const sel = getSelection();
      expect(sel.empty).toBe(false);
      expect(sel.from).toBe(5);
      expect(sel.to).toBe(5 + linkText.length);
    });

    it('should delete task link when pressed twice', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      editor.commands.setTextSelection(5);

      // First delete selects
      pressDelete();
      expect(getSelection().empty).toBe(false);

      // Second delete deletes
      pressDelete();

      expect(editor.state.doc.textContent).toBe('foo ');
    });
  });

  describe('Arrow key navigation', () => {
    it('should skip over task link when pressing Left arrow after link', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      const linkEnd = 5 + linkText.length;
      editor.commands.setTextSelection(linkEnd);

      pressLeft();

      expect(getSelection().from).toBe(5); // Before the link
    });

    it('should skip over task link when pressing Right arrow before link', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText}</p>`,
      });

      editor.commands.setTextSelection(5); // Before [[

      pressRight();

      expect(getSelection().from).toBe(5 + linkText.length); // After the link
    });

    it('should not interfere when not adjacent to a task link', () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: '<p>foo bar</p>',
      });

      editor.commands.setTextSelection(4); // After "foo"

      const initialPos = getSelection().from;

      pressLeft();

      // Our handler returns false, allowing default behavior
      // In jsdom, default cursor movement may not work fully
      const sel = getSelection();
      expect(sel.from).toBeLessThanOrEqual(initialPos);
    });
  });

  describe('Near-miss task link detection', () => {
    it('should render a near-miss warning for a 27-char task ID', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See [[T:${NEAR_MISS_TASK_ID}|Step 1: Write failing tests]]</p>`,
      });

      // Wait for decorations to be applied
      await flushPromises();

      const nearMissWidgets = editor.view.dom.querySelectorAll('.task-link-near-miss');
      expect(nearMissWidgets.length).toBe(1);

      // The original text should be hidden
      const hiddenSpans = editor.view.dom.querySelectorAll('.task-link-hidden');
      expect(hiddenSpans.length).toBe(1);
    });

    it('should show "Did you mean?" with click to fix when suggestion is available', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See [[T:${NEAR_MISS_TASK_ID}|Step 1: Write failing tests]]</p>`,
      });

      await flushPromises();

      // Force re-render to pick up the near-miss suggestion
      editor.view.dispatch(editor.view.state.tr.setMeta('forceTaskLinkDecoration', true));
      await flushPromises();

      const widget = editor.view.dom.querySelector('.task-link-near-miss');
      expect(widget).not.toBeNull();
      expect(widget!.textContent).toContain('Did you mean');
      expect(widget!.textContent).toContain('click to fix');
    });

    it('should have data-task-id attribute with the near-miss ID', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See [[T:${NEAR_MISS_TASK_ID}|Some Task]]</p>`,
      });

      await flushPromises();

      const widget = editor.view.dom.querySelector('.task-link-near-miss');
      expect(widget).not.toBeNull();
      expect(widget!.getAttribute('data-task-id')).toBe(NEAR_MISS_TASK_ID);
    });
  });
});

describe('TaskLink hover title', () => {
  let editor: Editor;
  let scrollWidth: jest.SpyInstance;
  let clientWidth: jest.SpyInstance;

  beforeEach(() => {
    clearTaskLinkCache();
    // Earlier tests leave queued task.get overrides; start from a known task
    mockElectronAPI.task.get
      .mockReset()
      .mockImplementation(() => Promise.resolve({ ...TEST_TASK }));
    scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get');
    clientWidth = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  });

  afterEach(() => {
    editor.destroy();
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
    // This describe's beforeEach replaces task.get with a single-return stub; restore the
    // per-taskId dispatcher so it doesn't leak into later tests (e.g. deleted-task handling).
    mockElectronAPI.task.get.mockReset().mockImplementation(defaultTaskGetImpl);
  });

  async function chip(): Promise<HTMLElement> {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>[[T:${TASK_ID_1}|Test Task]]</p>`,
    });
    await waitForCondition(() => {
      const w = editor.view.dom.querySelector('.task-link');
      return w?.textContent?.includes('| Test Task') ?? false;
    });
    return editor.view.dom.querySelector<HTMLElement>('.task-link')!;
  }

  it('shows the full "SLUG | State | Title" text on hover when the chip is clipped', async () => {
    scrollWidth.mockReturnValue(600);
    const el = await chip();
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(el.getAttribute('title')).toBe(el.textContent);
    expect(el.getAttribute('title')).toMatch(/^\S+ \| .+ \| Test Task$/);
  });

  it('adds no title when the chip is not clipped', async () => {
    scrollWidth.mockReturnValue(400);
    const el = await chip();
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(el.hasAttribute('title')).toBe(false);
  });
});

/**
 * Tests for view-local unfurl state tracking (toggle/collapse/unfurl-all/collapse-all)
 * and position remapping across document edits.
 */
describe('Unfurl state tracking', () => {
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

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;
  const linkText2 = `[[T:${TASK_ID_2}|Another Task]]`;

  // "foo " is 4 chars, so the link starts at doc position 5
  function rangeOf(linkText: string, offset = 5): { from: number; to: number } {
    return { from: offset, to: offset + linkText.length };
  }

  it('should report a task link as not unfurled by default', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it('should unfurl a task link when toggled', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);

    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(true);
  });

  it('should collapse an unfurled task link when toggled again', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    editor.commands.toggleTaskLinkUnfurl(from, to);

    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it('should collapse an unfurled task link via collapseTaskLinkUnfurl', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    editor.commands.collapseTaskLinkUnfurl(from, to);

    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it('should be a no-op to collapse a task link that is not unfurled', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    expect(() => editor.commands.collapseTaskLinkUnfurl(from, to)).not.toThrow();
    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it('should find all task link ranges in the document', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>See ${linkText1} and ${linkText2}</p>`,
    });
    await flushPromises();

    const ranges = findAllTaskLinkRanges(editor.state.doc);
    expect(ranges).toHaveLength(2);
  });

  it('should unfurl every task link in the note via unfurlAllTaskLinks', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>See ${linkText1} and ${linkText2}</p>`,
    });
    await flushPromises();

    editor.commands.unfurlAllTaskLinks();

    const ranges = getUnfurledTaskLinkRanges(editor.state);
    expect(ranges).toHaveLength(2);
    for (const { from, to } of ranges) {
      expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(true);
    }
  });

  it('should collapse every task link in the note via collapseAllTaskLinks', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>See ${linkText1} and ${linkText2}</p>`,
    });
    await flushPromises();

    editor.commands.unfurlAllTaskLinks();
    expect(getUnfurledTaskLinkRanges(editor.state)).toHaveLength(2);

    editor.commands.collapseAllTaskLinks();
    expect(getUnfurledTaskLinkRanges(editor.state)).toHaveLength(0);
  });

  describe('position remapping across edits', () => {
    it('should remap an unfurled range when text is inserted earlier in the document', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText1}</p>`,
      });
      await flushPromises();

      const { from, to } = rangeOf(linkText1);
      editor.commands.toggleTaskLinkUnfurl(from, to);
      expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(true);

      // Insert text before the link - the stored range must shift with it
      editor.commands.setTextSelection(1);
      editor.commands.insertContent('XXXXX ');
      const shift = 'XXXXX '.length;

      expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
      expect(isTaskLinkUnfurled(editor.state, from + shift, to + shift)).toBe(true);
    });

    it('should drop the unfurled entry when the task link text is deleted', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText1}</p>`,
      });
      await flushPromises();

      const { from, to } = rangeOf(linkText1);
      editor.commands.toggleTaskLinkUnfurl(from, to);
      expect(getUnfurledTaskLinkRanges(editor.state)).toHaveLength(1);

      editor.view.dispatch(editor.state.tr.delete(from, to));

      expect(getUnfurledTaskLinkRanges(editor.state)).toHaveLength(0);
    });

    it('should not affect an unrelated unfurled link when another link elsewhere is toggled', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>See ${linkText1} and ${linkText2}</p>`,
      });
      await flushPromises();

      const ranges = findAllTaskLinkRanges(editor.state.doc);
      expect(ranges).toHaveLength(2);
      const [range1, range2] = ranges;

      editor.commands.toggleTaskLinkUnfurl(range1!.from, range1!.to);
      expect(isTaskLinkUnfurled(editor.state, range1!.from, range1!.to)).toBe(true);
      expect(isTaskLinkUnfurled(editor.state, range2!.from, range2!.to)).toBe(false);
    });
  });
});

describe('Unfurl card rendering (Step 3)', () => {
  let editor: Editor;

  const MockReactRenderer = ReactRenderer as unknown as jest.Mock;

  beforeEach(() => {
    clearTaskLinkCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;
  const linkTextDeleted = `[[T:${TASK_ID_DELETED}|Gone Task]]`;

  function rangeOf(linkText: string, offset = 5): { from: number; to: number } {
    return { from: offset, to: offset + linkText.length };
  }

  function chip(): HTMLElement | null {
    return editor.view.dom.querySelector('.task-link');
  }

  function widgetHost(): HTMLElement | null {
    return editor.view.dom.querySelector('.react-renderer[data-task-id]');
  }

  // The constructor args / returned mock instance for the most recent `new
  // ReactRenderer(...)` call — i.e. the card currently mounted by TaskLink.ts.
  function latestCardCall(): { component: unknown; props: Record<string, unknown> } | undefined {
    const call = MockReactRenderer.mock.calls.at(-1) as
      [unknown, { props?: Record<string, unknown> }] | undefined;
    if (!call) {
      return undefined;
    }
    return { component: call[0], props: call[1].props ?? {} };
  }

  function latestCardInstance(): { destroy: jest.Mock } | undefined {
    return MockReactRenderer.mock.results.at(-1)?.value as { destroy: jest.Mock } | undefined;
  }

  it('mounts a card renderer with the mapped task data and keeps the chip visible when unfurled', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();
    expect(chip()).not.toBeNull();
    expect(MockReactRenderer).not.toHaveBeenCalled();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();

    expect(chip()).not.toBeNull();
    expect(widgetHost()).not.toBeNull();
    const call = latestCardCall();
    expect(call?.props['task']).toMatchObject({ id: TASK_ID_1, title: 'Test Task' });
    expect(call?.props['taskId']).toBe(TASK_ID_1);
  });

  it('destroys the mounted renderer and restores the chip when collapsed again', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();
    const instance = latestCardInstance();
    expect(instance).toBeDefined();

    editor.commands.collapseTaskLinkUnfurl(from, to);
    await flushPromises();

    expect(instance?.destroy).toHaveBeenCalled();
    expect(widgetHost()).toBeNull();
    expect(chip()).not.toBeNull();
  });

  it("collapses back to a chip when the card's onCollapse prop fires", async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();

    const onCollapse = latestCardCall()?.props['onCollapse'] as (() => void) | undefined;
    onCollapse?.();
    await flushPromises();

    expect(widgetHost()).toBeNull();
    expect(chip()).not.toBeNull();
    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it("opens the project window with the right ids when the card's onGoToTicket prop fires", async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();

    const onGoToTicket = latestCardCall()?.props['onGoToTicket'] as (() => void) | undefined;
    onGoToTicket?.();
    await flushPromises();

    expect(mockElectronAPI.project.openWindowWithTask).toHaveBeenCalledWith(
      TEST_TASK.projectId,
      TASK_ID_1
    );
  });

  it('passes a null task to the card for a deleted task, so only Collapse is available', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkTextDeleted}</p>`,
    });
    await flushPromises();
    await waitForCondition(() => editor.view.dom.querySelector('.task-link-broken') !== null);

    const { from, to } = rangeOf(linkTextDeleted);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();

    const call = latestCardCall();
    expect(call?.props['task']).toBeNull();
    expect(call?.props['onCollapse']).toBeInstanceOf(Function);
  });

  it('destroys any still-mounted card renderers when the editor is destroyed', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();
    const instance = latestCardInstance();

    expect(() => editor.destroy()).not.toThrow();
    expect(instance?.destroy).toHaveBeenCalled();
    // afterEach's editor.destroy() call would double-destroy otherwise
    editor = undefined as unknown as Editor;
  });
});

describe('Unfurl card placement and scroll-into-view (Step 4)', () => {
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

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;

  function rangeOf(linkText: string, offset = 5): { from: number; to: number } {
    return { from: offset, to: offset + linkText.length };
  }

  function widgetHost(): HTMLElement | null {
    return editor.view.dom.querySelector('.react-renderer[data-task-id]');
  }

  it('places the card as a sibling block after the enclosing paragraph, not nested inside it', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p><p>bar</p>`,
    });
    await flushPromises();

    const [range] = findAllTaskLinkRanges(editor.state.doc);
    editor.commands.toggleTaskLinkUnfurl(range!.from, range!.to);
    await flushPromises();

    const firstParagraph = editor.view.dom.querySelectorAll('p')[0]!;
    const widget = widgetHost();
    expect(widget).not.toBeNull();
    // The card must not be nested inside the paragraph that held the link...
    expect(firstParagraph.contains(widget)).toBe(false);
    // ...it appears as a block directly below that paragraph.
    expect(firstParagraph.nextElementSibling).toBe(widget);
  });

  it('keeps the card inside the enclosing list item, not after the whole list', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<ul><li><p>foo ${linkText1}</p><p>bar</p></li></ul>`,
    });
    await flushPromises();

    const [range] = findAllTaskLinkRanges(editor.state.doc);
    editor.commands.toggleTaskLinkUnfurl(range!.from, range!.to);
    await flushPromises();

    const listItem = editor.view.dom.querySelector('li')!;
    const list = editor.view.dom.querySelector('ul')!;
    const firstParagraph = listItem.querySelector('p')!;
    const widget = widgetHost();
    expect(widget).not.toBeNull();
    expect(listItem.contains(widget)).toBe(true);
    expect(firstParagraph.nextElementSibling).toBe(widget);
    expect(list.nextElementSibling).not.toBe(widget);
  });

  describe('scroll-into-view on unfurl', () => {
    let originalScrollIntoView: typeof Element.prototype.scrollIntoView;
    let scrollSpy: jest.Mock;

    beforeEach(() => {
      scrollSpy = jest.fn();
      originalScrollIntoView = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scrollSpy;
    });

    afterEach(() => {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    });

    it('scrolls the newly-unfurled card into view', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText1}</p>`,
      });
      await flushPromises();

      const { from, to } = rangeOf(linkText1);
      editor.commands.toggleTaskLinkUnfurl(from, to);
      await flushPromises();

      expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest' }));
    });

    it('does not scroll again on unrelated doc changes while already unfurled', async () => {
      editor = new Editor({
        extensions: [StarterKit, TaskLinkExtension],
        content: `<p>foo ${linkText1}</p>`,
      });
      await flushPromises();

      const { from, to } = rangeOf(linkText1);
      editor.commands.toggleTaskLinkUnfurl(from, to);
      await flushPromises();
      scrollSpy.mockClear();

      editor.commands.insertContentAt(editor.state.doc.content.size, ' more text');
      await flushPromises();

      expect(scrollSpy).not.toHaveBeenCalled();
    });
  });
});

describe('Live header updates on the unfurl card (Step 5)', () => {
  let editor: Editor;

  const MockReactRenderer = ReactRenderer as unknown as jest.Mock;

  beforeEach(() => {
    clearTaskLinkCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;

  function rangeOf(linkText: string, offset = 5): { from: number; to: number } {
    return { from: offset, to: offset + linkText.length };
  }

  function chip(): HTMLElement | null {
    return editor.view.dom.querySelector('.task-link');
  }

  function widgetHost(): HTMLElement | null {
    return editor.view.dom.querySelector('.react-renderer[data-task-id]');
  }

  function latestCardCall(): { props: Record<string, unknown> } | undefined {
    const call = MockReactRenderer.mock.calls.at(-1) as
      [unknown, { props?: Record<string, unknown> }] | undefined;
    if (!call) {
      return undefined;
    }
    return { props: call[1].props ?? {} };
  }

  async function unfurlLinkText1(): Promise<{ from: number; to: number }> {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();
    const { from, to } = rangeOf(linkText1);
    editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();
    return { from, to };
  }

  it("updates the unfurled card's data when task.onUpdated fires", async () => {
    await unfurlLinkText1();
    expect(latestCardCall()?.props['task']).toMatchObject({ title: 'Test Task' });

    const onUpdated = mockElectronAPI.task.onUpdated.mock.calls[0][0] as (data: {
      task: typeof TEST_TASK;
    }) => void;
    onUpdated({ task: { ...TEST_TASK, title: 'Updated Title' } });
    await flushPromises();

    expect(latestCardCall()?.props['task']).toMatchObject({ title: 'Updated Title' });
    expect(widgetHost()).not.toBeNull();
  });

  it("updates the unfurled card's state when task.onStateChanged fires", async () => {
    await unfurlLinkText1();
    expect(latestCardCall()?.props['task']).toMatchObject({ stateName: 'Open' });

    const onStateChanged = mockElectronAPI.task.onStateChanged.mock.calls[0][0] as (data: {
      task: typeof TEST_TASK;
    }) => void;
    onStateChanged({ task: { ...TEST_TASK, stateName: 'Closed', stateColor: '#999999' } });
    await flushPromises();

    expect(latestCardCall()?.props['task']).toMatchObject({
      stateName: 'Closed',
      stateColor: '#999999',
    });
  });

  it('switches the unfurled card to the deleted placeholder when task.onDeleted fires, without collapsing it', async () => {
    const { from, to } = await unfurlLinkText1();

    const onDeleted = mockElectronAPI.task.onDeleted.mock.calls[0][0] as (data: {
      taskId: string;
    }) => void;
    onDeleted({ taskId: TASK_ID_1 });
    await flushPromises();

    expect(latestCardCall()?.props['task']).toBeNull();
    // Still unfurled (not collapsed back to a chip) - just showing the placeholder.
    expect(widgetHost()).not.toBeNull();
    expect(chip()).not.toBeNull();
    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(true);
  });
});

describe('allowUnfurl: false disables unfurl entirely (Step 6)', () => {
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

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;

  function rangeOf(linkText: string, offset = 5): { from: number; to: number } {
    return { from: offset, to: offset + linkText.length };
  }

  function hasSuggestionPlugin(ed: Editor): boolean {
    return ed.state.plugins.some((p) =>
      (p as unknown as { key: string }).key.startsWith('taskLinkSuggestion$')
    );
  }

  it('omits the autocomplete Suggestion plugin when allowUnfurl is false', () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension.configure({ allowUnfurl: false })],
      content: '<p>foo</p>',
    });

    expect(hasSuggestionPlugin(editor)).toBe(false);
  });

  it('includes the autocomplete Suggestion plugin by default', () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension],
      content: '<p>foo</p>',
    });

    expect(hasSuggestionPlugin(editor)).toBe(true);
  });

  it('makes toggleTaskLinkUnfurl a no-op when allowUnfurl is false', async () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension.configure({ allowUnfurl: false })],
      content: `<p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const { from, to } = rangeOf(linkText1);
    const result = editor.commands.toggleTaskLinkUnfurl(from, to);
    await flushPromises();

    expect(result).toBe(false);
    expect(isTaskLinkUnfurled(editor.state, from, to)).toBe(false);
  });

  it('makes collapseTaskLinkUnfurl, unfurlAllTaskLinks and collapseAllTaskLinks no-ops when allowUnfurl is false', () => {
    editor = new Editor({
      extensions: [StarterKit, TaskLinkExtension.configure({ allowUnfurl: false })],
      content: `<p>foo ${linkText1}</p>`,
    });
    const { from, to } = rangeOf(linkText1);

    expect(editor.commands.collapseTaskLinkUnfurl(from, to)).toBe(false);
    expect(editor.commands.unfurlAllTaskLinks()).toBe(false);
    expect(editor.commands.collapseAllTaskLinks()).toBe(false);
  });
});

describe('Unfurl card under a collapsed heading (GH #68)', () => {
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

  const linkText1 = `[[T:${TASK_ID_1}|Test Task]]`;

  function widgetHost(): HTMLElement | null {
    return editor.view.dom.querySelector('.react-renderer[data-task-id]');
  }

  it('hides the unfurled card when its enclosing heading is collapsed', async () => {
    editor = new Editor({
      extensions: [
        StarterKit.configure({ heading: false }),
        CollapsibleHeading,
        CollapseDecorations,
        TaskLinkExtension,
      ],
      content: `<h2 data-collapsed="true">Heading</h2><p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const [range] = findAllTaskLinkRanges(editor.state.doc);
    expect(range).toBeDefined();
    editor.commands.toggleTaskLinkUnfurl(range!.from, range!.to);
    await flushPromises();

    const host = widgetHost();
    expect(host).not.toBeNull();
    expect(host!.classList.contains('collapsed-content')).toBe(true);
  });

  it('does not hide the unfurled card when the enclosing heading is expanded', async () => {
    editor = new Editor({
      extensions: [
        StarterKit.configure({ heading: false }),
        CollapsibleHeading,
        CollapseDecorations,
        TaskLinkExtension,
      ],
      content: `<h2>Heading</h2><p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const [range] = findAllTaskLinkRanges(editor.state.doc);
    expect(range).toBeDefined();
    editor.commands.toggleTaskLinkUnfurl(range!.from, range!.to);
    await flushPromises();

    const host = widgetHost();
    expect(host).not.toBeNull();
    expect(host!.classList.contains('collapsed-content')).toBe(false);
  });

  it('un-hides the card once the heading is expanded again', async () => {
    editor = new Editor({
      extensions: [
        StarterKit.configure({ heading: false }),
        CollapsibleHeading,
        CollapseDecorations,
        TaskLinkExtension,
      ],
      content: `<h2 data-collapsed="true">Heading</h2><p>foo ${linkText1}</p>`,
    });
    await flushPromises();

    const [range] = findAllTaskLinkRanges(editor.state.doc);
    editor.commands.toggleTaskLinkUnfurl(range!.from, range!.to);
    await flushPromises();
    expect(widgetHost()!.classList.contains('collapsed-content')).toBe(true);

    // Expand the heading - find it by position (always at doc position 0 here).
    editor.commands.focus('start');
    editor.commands.toggleHeadingCollapse();
    await flushPromises();

    expect(widgetHost()!.classList.contains('collapsed-content')).toBe(false);
  });
});
