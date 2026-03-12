/**
 * Tests for CutLine Extension
 *
 * Tests that Mod-x (Cmd+X on Mac, Ctrl+X on Windows/Linux) cuts the current line
 * when there is no selection, similar to VS Code and Sublime Text behavior.
 *
 * When there IS a selection, the default cut behavior should be used.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { CutLine } from '../CutLine';
import { NotecoveTable, NotecoveTableRow, NotecoveTableHeader, NotecoveTableCell } from '../Table';
import { waitForCondition } from '../../../../__tests__/test-utils';

// Mock clipboard API
const mockClipboard = {
  writeText: jest.fn().mockResolvedValue(undefined),
};

Object.defineProperty(navigator, 'clipboard', {
  value: mockClipboard,
  writable: true,
});

/**
 * Helper to find text position in editor document
 */
function findTextPosition(editor: Editor, searchText: string, offset = 0): number {
  let foundPos = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(searchText)) {
      foundPos = pos + offset;
      return false;
    }
    return true;
  });
  return foundPos;
}

describe('CutLine Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    jest.clearAllMocks();
    editor = new Editor({
      extensions: [StarterKit, CutLine],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  describe('cutLine command', () => {
    it('should cut the current line when cursor is in the middle of a line', async () => {
      editor.commands.setContent('<p>First line</p><p>Second line</p><p>Third line</p>');

      // Position cursor in "Second line"
      const pos = findTextPosition(editor, 'Second line', 3); // After "Sec"
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);

      // Wait for async clipboard operation
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      // Line should be copied to clipboard with newline
      expect(mockClipboard.writeText).toHaveBeenCalledWith('Second line\n');

      // Line should be deleted from document
      const html = editor.getHTML();
      expect(html).toContain('First line');
      expect(html).not.toContain('Second line');
      expect(html).toContain('Third line');
    });

    it('should cut the first line of document', async () => {
      editor.commands.setContent('<p>First line</p><p>Second line</p>');

      // Position cursor at start of first line
      const pos = findTextPosition(editor, 'First line');
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      expect(mockClipboard.writeText).toHaveBeenCalledWith('First line\n');

      // First line should be deleted
      const html = editor.getHTML();
      expect(html).not.toContain('First line');
      expect(html).toContain('Second line');
    });

    it('should cut the last line of document', async () => {
      editor.commands.setContent('<p>First line</p><p>Last line</p>');

      // Position cursor in "Last line"
      const pos = findTextPosition(editor, 'Last line');
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      expect(mockClipboard.writeText).toHaveBeenCalledWith('Last line\n');

      // Last line should be deleted
      const html = editor.getHTML();
      expect(html).toContain('First line');
      expect(html).not.toContain('Last line');
    });

    it('should cut an empty line', async () => {
      editor.commands.setContent('<p>First line</p><p></p><p>Third line</p>');

      // Position cursor in the empty paragraph using focus command
      // The empty paragraph is after "First line" paragraph
      // We can use the editor's selection commands to navigate there
      editor.commands.focus('start');
      // Move to end of first paragraph, then forward into the empty paragraph
      // Alternatively, find the position by traversing the document
      let emptyParaPos = 0;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'paragraph' && node.textContent === '') {
          emptyParaPos = pos + 1; // Position inside the empty paragraph
          return false;
        }
        return true;
      });

      expect(emptyParaPos).toBeGreaterThan(0);
      editor.commands.setTextSelection(emptyParaPos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      // Empty line should still copy a newline
      expect(mockClipboard.writeText).toHaveBeenCalledWith('\n');
    });

    it('should handle single line document', async () => {
      editor.commands.setContent('<p>Only line</p>');

      // Position cursor in the line
      const pos = findTextPosition(editor, 'Only line');
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      expect(mockClipboard.writeText).toHaveBeenCalledWith('Only line\n');

      // Document should still have an empty paragraph (TipTap/ProseMirror requirement)
      const html = editor.getHTML();
      expect(html).not.toContain('Only line');
    });

    it('should return false when there is a selection', () => {
      editor.commands.setContent('<p>First line</p><p>Second line</p>');

      // Create a selection
      const from = findTextPosition(editor, 'First line');
      const to = findTextPosition(editor, 'First line', 5);
      editor.commands.setTextSelection({ from, to });

      // Cut line should return false to let default cut handle it
      const result = editor.commands.cutLine();

      expect(result).toBe(false);

      // Clipboard should NOT have been called (default cut will handle it)
      expect(mockClipboard.writeText).not.toHaveBeenCalled();
    });

    it('should cut heading line', async () => {
      editor.commands.setContent('<h1>My Heading</h1><p>Paragraph</p>');

      // Position cursor in heading
      const pos = findTextPosition(editor, 'My Heading');
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      expect(mockClipboard.writeText).toHaveBeenCalledWith('My Heading\n');

      // Heading should be deleted
      const html = editor.getHTML();
      expect(html).not.toContain('My Heading');
      expect(html).toContain('Paragraph');
    });

    it('should cut list item line', async () => {
      editor.commands.setContent('<ul><li>First item</li><li>Second item</li></ul>');

      // Position cursor in "Second item"
      const pos = findTextPosition(editor, 'Second item');
      editor.commands.setTextSelection(pos);

      // Cut line
      const result = editor.commands.cutLine();

      expect(result).toBe(true);
      await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

      expect(mockClipboard.writeText).toHaveBeenCalledWith('Second item\n');

      // List item should be deleted
      const html = editor.getHTML();
      expect(html).toContain('First item');
      expect(html).not.toContain('Second item');
    });
  });

  describe('keyboard shortcut', () => {
    it('should have Mod-x keyboard shortcut registered', () => {
      // The presence of the extension with addKeyboardShortcuts is tested by the commands above
      // This is just a sanity check that the extension is loaded
      expect(editor.extensionManager.extensions.some((ext) => ext.name === 'cutLine')).toBe(true);
    });
  });
});

describe('CutLine with Tables', () => {
  let editor: Editor;

  beforeEach(() => {
    jest.clearAllMocks();
    editor = new Editor({
      extensions: [
        StarterKit,
        CutLine,
        NotecoveTable,
        NotecoveTableRow,
        NotecoveTableHeader,
        NotecoveTableCell,
      ],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('should cut cell content when Mod-x with no selection in a table cell', async () => {
    editor.commands.setContent(
      '<p>Before</p><table><tr><td><p>A</p></td><td><p>B</p></td></tr><tr><td><p>C</p></td><td><p>D</p></td></tr></table><p>After</p>'
    );

    // Position cursor inside a table cell containing "A"
    let cellPos = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'A') {
        cellPos = pos;
        return false;
      }
      return true;
    });
    editor.commands.setTextSelection(cellPos);

    // Mod-x with cursor in table cell should cut the cell content, not the table
    const result = editor.commands.cutLine();

    expect(result).toBe(true);
    await waitForCondition(() => mockClipboard.writeText.mock.calls.length > 0);

    expect(mockClipboard.writeText).toHaveBeenCalledWith('A\n');

    // Table should still be present, but cell "A" should be empty
    const html = editor.getHTML();
    expect(html).toMatch(/<table/);
    expect(html).toContain('B');
    expect(html).toContain('C');
    expect(html).toContain('D');
  });

  it('should delete table when Mod-x with text selection spanning entire table', () => {
    editor.commands.setContent(
      '<p>Before</p><table><tr><td><p>A</p></td><td><p>B</p></td></tr><tr><td><p>C</p></td><td><p>D</p></td></tr></table><p>After</p>'
    );

    // Find positions for start and end of table content
    let tableContentStart = 0;
    let tableContentEnd = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'table') {
        // Select from before first cell content to after last
        tableContentStart = pos + 1; // inside table
        tableContentEnd = pos + node.nodeSize - 1;
        return false;
      }
      return true;
    });

    // Create a text selection spanning the entire table
    editor.commands.setTextSelection({ from: tableContentStart, to: tableContentEnd });

    // Trigger keyboard shortcut directly
    const result = editor.commands.keyboardShortcut('Mod-x');
    expect(result).toBe(true);

    // Table should be gone
    const html = editor.getHTML();
    expect(html).not.toMatch(/<table/);
    expect(html).toContain('Before');
    expect(html).toContain('After');
  });
});
