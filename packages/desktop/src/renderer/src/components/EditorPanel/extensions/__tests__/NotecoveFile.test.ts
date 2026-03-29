/**
 * Tests for NotecoveFile TipTap Extension
 *
 * Verifies HTML serialization/parsing so Yjs documents round-trip
 * correctly between desktop and iOS.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NotecoveFile, type FileNodeAttrs } from '../NotecoveFile';

describe('NotecoveFile Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit, NotecoveFile],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  describe('Extension registration', () => {
    it('should register with name notecoveFile', () => {
      const ext = editor.extensionManager.extensions.find((e) => e.name === 'notecoveFile');
      expect(ext).toBeDefined();
    });
  });

  describe('insertFile command', () => {
    it('should insert a file node', () => {
      const attrs: Partial<FileNodeAttrs> = {
        attachmentId: 'abc123def456ghi789jkl012',
        sdId: 'sd-001',
        filename: 'report.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 102400,
      };

      editor.commands.insertFile(attrs);

      const json = editor.getJSON();
      const fileNode = json.content?.find((n) => n.type === 'notecoveFile');
      expect(fileNode).toBeDefined();
      expect(fileNode?.attrs?.['attachmentId']).toBe(attrs.attachmentId);
      expect(fileNode?.attrs?.['sdId']).toBe(attrs.sdId);
      expect(fileNode?.attrs?.['filename']).toBe(attrs.filename);
      expect(fileNode?.attrs?.['mimeType']).toBe(attrs.mimeType);
      expect(fileNode?.attrs?.['size']).toBe(attrs.size);
    });
  });

  describe('renderHTML', () => {
    it('should render with class notecove-file', () => {
      editor.commands.insertFile({
        attachmentId: 'attch01',
        sdId: 'sd-001',
        filename: 'archive.zip',
        mimeType: 'application/zip',
        size: 50000,
      });

      const html = editor.getHTML();
      expect(html).toContain('class="notecove-file"');
    });

    it('should render data-attachment-id attribute', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'file.txt',
        mimeType: 'text/plain',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).toContain('data-attachment-id="attid123"');
    });

    it('should render data-sd-id attribute', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'mystoragedir',
        filename: 'file.txt',
        mimeType: 'text/plain',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).toContain('data-sd-id="mystoragedir"');
    });

    it('should render data-filename attribute', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'my document.pdf',
        mimeType: 'application/pdf',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).toContain('data-filename="my document.pdf"');
    });

    it('should render data-mime-type attribute', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'data.csv',
        mimeType: 'text/csv',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).toContain('data-mime-type="text/csv"');
    });

    it('should render data-size attribute when provided', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'big.zip',
        mimeType: 'application/zip',
        size: 123456,
      });

      const html = editor.getHTML();
      expect(html).toContain('data-size="123456"');
    });

    it('should not render data-size when null', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'file.txt',
        mimeType: 'text/plain',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).not.toContain('data-size');
    });

    it('should include filename in HTML content', () => {
      editor.commands.insertFile({
        attachmentId: 'attid123',
        sdId: 'sd-001',
        filename: 'quarterly-report.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: null,
      });

      const html = editor.getHTML();
      expect(html).toContain('quarterly-report.docx');
    });
  });

  describe('parseHTML', () => {
    it('should parse a notecove-file div back into a node', () => {
      const html = `<div class="notecove-file" data-attachment-id="parsedid" data-sd-id="sd-parse" data-filename="parsed.zip" data-mime-type="application/zip" data-size="9876"></div>`;

      editor.commands.setContent(html);

      const json = editor.getJSON();
      const fileNode = json.content?.find((n) => n.type === 'notecoveFile');
      expect(fileNode).toBeDefined();
      expect(fileNode?.attrs?.['attachmentId']).toBe('parsedid');
      expect(fileNode?.attrs?.['sdId']).toBe('sd-parse');
      expect(fileNode?.attrs?.['filename']).toBe('parsed.zip');
      expect(fileNode?.attrs?.['mimeType']).toBe('application/zip');
      expect(fileNode?.attrs?.['size']).toBe(9876);
    });

    it('should parse node with null size when data-size is absent', () => {
      const html = `<div class="notecove-file" data-attachment-id="noid" data-sd-id="sd-x" data-filename="file.txt" data-mime-type="text/plain"></div>`;

      editor.commands.setContent(html);

      const json = editor.getJSON();
      const fileNode = json.content?.find((n) => n.type === 'notecoveFile');
      expect(fileNode?.attrs?.['size']).toBeNull();
    });
  });

  describe('round-trip serialization', () => {
    it('should round-trip through getHTML/setContent without data loss', () => {
      editor.commands.insertFile({
        attachmentId: 'roundtripid',
        sdId: 'sd-rt',
        filename: 'data.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 55000,
      });

      const html = editor.getHTML();

      // New editor, parse the HTML
      const editor2 = new Editor({
        extensions: [StarterKit, NotecoveFile],
        content: html,
      });

      const json2 = editor2.getJSON();
      const fileNode = json2.content?.find((n) => n.type === 'notecoveFile');

      expect(fileNode?.attrs?.['attachmentId']).toBe('roundtripid');
      expect(fileNode?.attrs?.['sdId']).toBe('sd-rt');
      expect(fileNode?.attrs?.['filename']).toBe('data.xlsx');
      expect(fileNode?.attrs?.['mimeType']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(fileNode?.attrs?.['size']).toBe(55000);

      editor2.destroy();
    });
  });
});
