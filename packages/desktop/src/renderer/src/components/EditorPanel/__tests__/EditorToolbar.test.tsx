/**
 * EditorToolbar Tests
 *
 * Tests for the editor toolbar component, particularly the image button.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EditorToolbar } from '../EditorToolbar';
import type { Editor } from '@tiptap/react';

// Mock editor with minimal implementation
function createMockEditor(overrides: Partial<Editor> = {}): Editor {
  const chainableMethods = {
    focus: jest.fn().mockReturnThis(),
    toggleBold: jest.fn().mockReturnThis(),
    toggleItalic: jest.fn().mockReturnThis(),
    toggleUnderline: jest.fn().mockReturnThis(),
    toggleStrike: jest.fn().mockReturnThis(),
    toggleCode: jest.fn().mockReturnThis(),
    toggleCodeBlock: jest.fn().mockReturnThis(),
    toggleHeading: jest.fn().mockReturnThis(),
    toggleBulletList: jest.fn().mockReturnThis(),
    toggleOrderedList: jest.fn().mockReturnThis(),
    convertToTaskItem: jest.fn().mockReturnThis(),
    convertToListItem: jest.fn().mockReturnThis(),
    toggleTaskItem: jest.fn().mockReturnThis(),
    toggleBlockquote: jest.fn().mockReturnThis(),
    setHorizontalRule: jest.fn().mockReturnThis(),
    undo: jest.fn().mockReturnThis(),
    redo: jest.fn().mockReturnThis(),
    run: jest.fn(),
  };

  return {
    chain: jest.fn().mockReturnValue(chainableMethods),
    isActive: jest.fn().mockReturnValue(false),
    can: jest.fn().mockReturnValue({
      undo: jest.fn().mockReturnValue(true),
      redo: jest.fn().mockReturnValue(true),
    }),
    // Required by useEditorState to subscribe to transactions
    on: jest.fn(),
    off: jest.fn(),
    ...overrides,
  } as unknown as Editor;
}

describe('EditorToolbar', () => {
  describe('image button', () => {
    it('renders image button with correct tooltip', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      // Find by aria-label
      const imageButton = screen.getByRole('button', { name: /insert image/i });
      expect(imageButton).toBeInTheDocument();
    });

    it('calls onImageButtonClick when image button is clicked', () => {
      const editor = createMockEditor();
      const onImageButtonClick = jest.fn();
      render(<EditorToolbar editor={editor} onImageButtonClick={onImageButtonClick} />);

      const imageButton = screen.getByRole('button', { name: /insert image/i });
      fireEvent.click(imageButton);

      expect(onImageButtonClick).toHaveBeenCalled();
    });

    it('image button is positioned after horizontal rule', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      // Get all buttons
      const buttons = screen.getAllByRole('button');
      const buttonLabels = buttons.map((btn) => btn.getAttribute('aria-label') ?? btn.textContent);

      // Find positions
      const hrIndex = buttonLabels.findIndex((label) => label.includes('Horizontal'));
      const imageIndex = buttonLabels.findIndex((label) => label.includes('Insert image'));
      const undoIndex = buttonLabels.findIndex((label) => label.includes('Undo'));

      // Image should come after HR and before Undo
      expect(imageIndex).toBeGreaterThan(hrIndex);
      expect(imageIndex).toBeLessThan(undoIndex);
    });

    it('passes button element to onImageButtonClick for positioning', () => {
      const editor = createMockEditor();
      const onImageButtonClick = jest.fn();
      render(<EditorToolbar editor={editor} onImageButtonClick={onImageButtonClick} />);

      const imageButton = screen.getByRole('button', { name: /insert image/i });
      fireEvent.click(imageButton);

      // Callback should receive the button element
      expect(onImageButtonClick).toHaveBeenCalledWith(imageButton);
    });
  });

  describe('returns null when no editor', () => {
    it('renders nothing when editor is null', () => {
      const { container } = render(<EditorToolbar editor={null} />);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('handles uninitialized editor state', () => {
    it('does not crash when editor can() throws during early initialization', () => {
      // Reproduces: "Cannot read properties of null (reading 'can')" thrown from
      // inside Editor.can() when commandManager is not yet set up (TipTap 3.x).
      // e.state.selection CAN be truthy while commandManager is still null —
      // hasState alone is insufficient; the selector must catch throws from e.can().
      const editor = createMockEditor({
        // state has a selection (hasState = true), but can() still throws
        state: { selection: {} } as unknown as Editor['state'],
        can: jest.fn().mockImplementation(() => {
          throw new TypeError("Cannot read properties of null (reading 'can')");
        }),
      });
      expect(() => render(<EditorToolbar editor={editor} />)).not.toThrow();
    });
  });

  describe('code block button', () => {
    it('renders code block button with correct tooltip', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      const codeBlockButton = screen.getByRole('button', { name: /code block/i });
      expect(codeBlockButton).toBeInTheDocument();
    });

    it('toggles code block when clicked', () => {
      const chainableMethods = {
        focus: jest.fn().mockReturnThis(),
        toggleBold: jest.fn().mockReturnThis(),
        toggleItalic: jest.fn().mockReturnThis(),
        toggleUnderline: jest.fn().mockReturnThis(),
        toggleStrike: jest.fn().mockReturnThis(),
        toggleCode: jest.fn().mockReturnThis(),
        toggleCodeBlock: jest.fn().mockReturnThis(),
        toggleHeading: jest.fn().mockReturnThis(),
        toggleBulletList: jest.fn().mockReturnThis(),
        toggleOrderedList: jest.fn().mockReturnThis(),
        convertToTaskItem: jest.fn().mockReturnThis(),
        convertToListItem: jest.fn().mockReturnThis(),
        toggleTaskItem: jest.fn().mockReturnThis(),
        toggleBlockquote: jest.fn().mockReturnThis(),
        setHorizontalRule: jest.fn().mockReturnThis(),
        undo: jest.fn().mockReturnThis(),
        redo: jest.fn().mockReturnThis(),
        run: jest.fn(),
      };

      const editor = createMockEditor({
        chain: jest.fn().mockReturnValue(chainableMethods),
      });

      render(<EditorToolbar editor={editor} />);

      const codeBlockButton = screen.getByRole('button', { name: /code block/i });
      fireEvent.click(codeBlockButton);

      expect(chainableMethods.focus).toHaveBeenCalled();
      expect(chainableMethods.toggleCodeBlock).toHaveBeenCalled();
      expect(chainableMethods.run).toHaveBeenCalled();
    });

    it('highlights button when cursor is in code block', () => {
      const editor = createMockEditor({
        isActive: jest.fn((type: string) => type === 'codeBlock'),
      });

      render(<EditorToolbar editor={editor} />);

      const codeBlockButton = screen.getByRole('button', { name: /code block/i });
      // Button should have primary color when active
      expect(codeBlockButton).toHaveClass('MuiIconButton-colorPrimary');
    });

    it('code block button is positioned after blockquote', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      const buttons = screen.getAllByRole('button');
      const buttonLabels = buttons.map((btn) => btn.getAttribute('aria-label') ?? btn.textContent);

      // Find positions
      const blockquoteIndex = buttonLabels.findIndex((label) => label.includes('Blockquote'));
      const codeBlockIndex = buttonLabels.findIndex((label) => label.includes('Code block'));

      // Code block should come after blockquote
      expect(codeBlockIndex).toBeGreaterThan(blockquoteIndex);
    });
  });

  describe('comment buttons', () => {
    it('shows comment buttons by default', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} onCommentButtonClick={jest.fn()} />);

      expect(screen.getByRole('button', { name: /add comment/i })).toBeInTheDocument();
    });

    it('hides both comment buttons when hideCommentButtons is true', () => {
      const editor = createMockEditor();
      render(
        <EditorToolbar editor={editor} onCommentButtonClick={jest.fn()} hideCommentButtons={true} />
      );

      expect(screen.queryByRole('button', { name: /add comment/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /view comments/i })).not.toBeInTheDocument();
    });

    it('shows comment buttons when hideCommentButtons is false', () => {
      const editor = createMockEditor();
      render(
        <EditorToolbar
          editor={editor}
          onCommentButtonClick={jest.fn()}
          hideCommentButtons={false}
        />
      );

      expect(screen.getByRole('button', { name: /add comment/i })).toBeInTheDocument();
    });
  });

  describe('ARIA roles and labels (D-03, D-04)', () => {
    it('toolbar container has role="toolbar"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('toolbar')).toBeInTheDocument();
    });

    it('toolbar container has aria-label="Formatting"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      const toolbar = screen.getByRole('toolbar');
      expect(toolbar).toHaveAttribute('aria-label', 'Formatting');
    });

    it('Bold button has aria-label="Bold"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument();
    });

    it('Italic button has aria-label="Italic"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Italic' })).toBeInTheDocument();
    });

    it('H1 button has aria-label="Heading 1"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Heading 1' })).toBeInTheDocument();
    });

    it('H2 button has aria-label="Heading 2"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Heading 2' })).toBeInTheDocument();
    });

    it('H3 button has aria-label="Heading 3"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Heading 3' })).toBeInTheDocument();
    });

    it('Underline button has aria-label="Underline"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Underline' })).toBeInTheDocument();
    });

    it('Strikethrough button has aria-label="Strikethrough"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Strikethrough' })).toBeInTheDocument();
    });

    it('Inline code button has aria-label="Inline code"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Inline code' })).toBeInTheDocument();
    });

    it('Bullet list button has aria-label="Bullet list"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Bullet list' })).toBeInTheDocument();
    });

    it('Numbered list button has aria-label="Numbered list"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Numbered list' })).toBeInTheDocument();
    });

    it('Task list button has aria-label="Task list"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Task list' })).toBeInTheDocument();
    });

    it('Blockquote button has aria-label="Blockquote"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Blockquote' })).toBeInTheDocument();
    });

    it('Horizontal rule button has aria-label="Horizontal rule"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Horizontal rule' })).toBeInTheDocument();
    });

    it('Undo button has aria-label="Undo"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    });

    it('Redo button has aria-label="Redo"', () => {
      const editor = createMockEditor();
      render(<EditorToolbar editor={editor} />);

      expect(screen.getByRole('button', { name: 'Redo' })).toBeInTheDocument();
    });
  });
  describe('wide page toggle', () => {
    it('is hidden when no onWidePageToggle handler is provided', () => {
      render(<EditorToolbar editor={createMockEditor()} />);
      expect(screen.queryByRole('button', { name: /wide page|normal width/i })).toBeNull();
    });

    it('shows "Wide page" unpressed when in normal width and calls the handler', () => {
      const onWidePageToggle = jest.fn();
      render(
        <EditorToolbar
          editor={createMockEditor()}
          widePageMode={false}
          onWidePageToggle={onWidePageToggle}
        />
      );
      const button = screen.getByRole('button', { name: 'Wide page' });
      expect(button).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(button);
      expect(onWidePageToggle).toHaveBeenCalledTimes(1);
    });

    it('is disabled while the stored width is still loading', () => {
      const onWidePageToggle = jest.fn();
      render(
        <EditorToolbar
          editor={createMockEditor()}
          widePageLoading
          onWidePageToggle={onWidePageToggle}
        />
      );
      const button = screen.getByRole('button', { name: 'Wide page' });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(onWidePageToggle).not.toHaveBeenCalled();
    });

    it('shows "Normal width" pressed when in wide mode', () => {
      render(
        <EditorToolbar editor={createMockEditor()} widePageMode onWidePageToggle={jest.fn()} />
      );
      const button = screen.getByRole('button', { name: 'Normal width' });
      expect(button).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
