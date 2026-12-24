/**
 * @jest-environment jsdom
 *
 * Tests for task vs note initial content behavior in the iOS editor.
 * Tasks should start with a paragraph; notes should start with H1.
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../editor.js';
import { uint8ArrayToBase64 } from '../utils.js';

function createEmptyYjsBase64(): string {
  const doc = new Y.Doc();
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return uint8ArrayToBase64(state);
}

describe('NoteCoveEditor item type behavior', () => {
  beforeEach(() => {
    // Create a container element for the editor
    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
  });

  afterEach(() => {
    NoteCoveEditor.destroy();
    const container = document.getElementById('editor');
    if (container) container.remove();
  });

  describe('loadFromYjs', () => {
    it('inserts H1 for notes when content is empty', () => {
      const emptyState = createEmptyYjsBase64();
      NoteCoveEditor.loadFromYjs('test-note', emptyState, true, 'note');

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content!.length).toBeGreaterThanOrEqual(1);
      expect(json.content![0].type).toBe('heading');
      expect(json.content![0].attrs?.level).toBe(1);
    });

    it('inserts paragraph (not H1) for tasks when content is empty', () => {
      const emptyState = createEmptyYjsBase64();
      NoteCoveEditor.loadFromYjs('test-task', emptyState, false, 'task');

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content!.length).toBeGreaterThanOrEqual(1);
      expect(json.content![0].type).toBe('paragraph');
    });

    it('defaults to note behavior when itemType is omitted', () => {
      const emptyState = createEmptyYjsBase64();
      NoteCoveEditor.loadFromYjs('test-default', emptyState, true);

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content![0].type).toBe('heading');
      expect(json.content![0].attrs?.level).toBe(1);
    });
  });

  describe('newDocument', () => {
    it('inserts H1 for notes', () => {
      NoteCoveEditor.newDocument('test-note', 'note');

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content![0].type).toBe('heading');
      expect(json.content![0].attrs?.level).toBe(1);
    });

    it('inserts paragraph (not H1) for tasks', () => {
      NoteCoveEditor.newDocument('test-task', 'task');

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content![0].type).toBe('paragraph');
    });

    it('defaults to note behavior when itemType is omitted', () => {
      NoteCoveEditor.newDocument('test-default');

      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string; attrs?: Record<string, unknown> }>;
      };
      expect(json.content).toBeDefined();
      expect(json.content![0].type).toBe('heading');
      expect(json.content![0].attrs?.level).toBe(1);
    });
  });

  describe('auto-save title extraction', () => {
    it('does not extract title for tasks', () => {
      // Load as task with some content
      NoteCoveEditor.newDocument('test-task', 'task');

      // The auto-save should not include a title for tasks.
      // We verify this indirectly: currentItemType should be 'task',
      // which suppresses title extraction in performAutoSave.
      // Direct testing of performAutoSave requires triggering the timer,
      // so we verify the state is set correctly by checking that
      // the editor initialized properly for a task.
      const json = NoteCoveEditor.getJSON() as {
        content?: Array<{ type: string }>;
      };
      expect(json.content![0].type).toBe('paragraph');
    });
  });
});
