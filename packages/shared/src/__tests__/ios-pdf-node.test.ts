/**
 * @jest-environment jsdom
 *
 * iOS NotecovePDF Node Tests
 *
 * Tests the iOS-specific NotecovePDF TipTap node which:
 * - Parses div.notecove-pdf elements (same schema as desktop)
 * - Renders a tappable PDF card with icon, filename, page count
 * - Handles async thumbnail loading via Swift bridge
 * - Opens QLPreviewController on tap via Swift bridge
 */

import { getSchema } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { DOMParser as ProseMirrorDOMParser, DOMSerializer } from '@tiptap/pm/model';
import { NotecovePDF, type NotecovePDFAttrs } from '../ios-editor/nodes/pdf';

describe('NotecovePDF iOS Node', () => {
  let schema: ReturnType<typeof getSchema>;

  beforeEach(() => {
    schema = getSchema([StarterKit, NotecovePDF]);
  });

  describe('parseHTML', () => {
    it('parses div.notecove-pdf with all attributes', () => {
      const html = `<div class="notecove-pdf"
        data-attachment-id="abc123def456ghi789jklmno"
        data-sd-id="sdId1234"
        data-filename="my-document.pdf"
        data-page-count="5">
      </div>`;

      const domParser = new DOMParser();
      const dom = domParser.parseFromString(`<div>${html}</div>`, 'text/html');
      const pmParser = ProseMirrorDOMParser.fromSchema(schema);
      const doc = pmParser.parse(dom.body.firstChild as Element);

      let foundNode = false;
      doc.descendants((node) => {
        if (node.type.name === 'notecovePdf') {
          foundNode = true;
          const attrs = node.attrs as NotecovePDFAttrs;
          expect(attrs.attachmentId).toBe('abc123def456ghi789jklmno');
          expect(attrs.sdId).toBe('sdId1234');
          expect(attrs.filename).toBe('my-document.pdf');
          expect(attrs.pageCount).toBe(5);
        }
      });

      expect(foundNode).toBe(true);
    });

    it('parses div.notecove-pdf with missing optional attributes', () => {
      const html = `<div class="notecove-pdf"
        data-attachment-id="abc123"
        data-sd-id="sdId1">
      </div>`;

      const domParser = new DOMParser();
      const dom = domParser.parseFromString(`<div>${html}</div>`, 'text/html');
      const pmParser = ProseMirrorDOMParser.fromSchema(schema);
      const doc = pmParser.parse(dom.body.firstChild as Element);

      let foundNode = false;
      doc.descendants((node) => {
        if (node.type.name === 'notecovePdf') {
          foundNode = true;
          const attrs = node.attrs as NotecovePDFAttrs;
          expect(attrs.attachmentId).toBe('abc123');
          expect(attrs.sdId).toBe('sdId1');
          expect(attrs.filename).toBeNull();
          expect(attrs.pageCount).toBeNull();
        }
      });

      expect(foundNode).toBe(true);
    });

    it('does not parse non-PDF div elements', () => {
      const html = `<div class="some-other-class" data-attachment-id="abc123"></div>`;
      const domParser = new DOMParser();
      const dom = domParser.parseFromString(`<div>${html}</div>`, 'text/html');
      const pmParser = ProseMirrorDOMParser.fromSchema(schema);
      const doc = pmParser.parse(dom.body.firstChild as Element);

      let foundNode = false;
      doc.descendants((node) => {
        if (node.type.name === 'notecovePdf') {
          foundNode = true;
        }
      });

      expect(foundNode).toBe(false);
    });
  });

  describe('renderHTML', () => {
    it('renders a div.notecove-pdf with data attributes', () => {
      const nodeType = schema.nodes['notecovePdf'];
      const node = nodeType.create({
        attachmentId: 'abc123def456ghi789jklmno',
        sdId: 'sdId1234',
        filename: 'my-document.pdf',
        pageCount: 5,
      } as NotecovePDFAttrs);

      const serializer = DOMSerializer.fromSchema(schema);
      const fragment = serializer.serializeFragment(schema.node('doc', null, [node]).content);
      const container = document.createElement('div');
      container.appendChild(fragment);

      const pdfEl = container.querySelector('.notecove-pdf');
      expect(pdfEl).not.toBeNull();
      expect(pdfEl?.getAttribute('data-attachment-id')).toBe('abc123def456ghi789jklmno');
      expect(pdfEl?.getAttribute('data-sd-id')).toBe('sdId1234');
      expect(pdfEl?.getAttribute('data-filename')).toBe('my-document.pdf');
      expect(pdfEl?.getAttribute('data-page-count')).toBe('5');
    });

    it('renders filename in the HTML output', () => {
      const nodeType = schema.nodes['notecovePdf'];
      const node = nodeType.create({
        attachmentId: 'xyz',
        sdId: 'sd1',
        filename: 'report.pdf',
        pageCount: null,
      } as NotecovePDFAttrs);

      const serializer = DOMSerializer.fromSchema(schema);
      const fragment = serializer.serializeFragment(schema.node('doc', null, [node]).content);
      const container = document.createElement('div');
      container.appendChild(fragment);
      expect(container.textContent).toContain('report.pdf');
    });

    it('renders page count when present', () => {
      const nodeType = schema.nodes['notecovePdf'];
      const node = nodeType.create({
        attachmentId: 'xyz',
        sdId: 'sd1',
        filename: 'report.pdf',
        pageCount: 12,
      } as NotecovePDFAttrs);

      const serializer = DOMSerializer.fromSchema(schema);
      const fragment = serializer.serializeFragment(schema.node('doc', null, [node]).content);
      const container = document.createElement('div');
      container.appendChild(fragment);
      expect(container.textContent).toContain('12');
    });

    it('omits data-page-count when pageCount is null', () => {
      const nodeType = schema.nodes['notecovePdf'];
      const node = nodeType.create({
        attachmentId: 'xyz',
        sdId: 'sd1',
        filename: null,
        pageCount: null,
      } as NotecovePDFAttrs);

      const serializer = DOMSerializer.fromSchema(schema);
      const fragment = serializer.serializeFragment(schema.node('doc', null, [node]).content);
      const container = document.createElement('div');
      container.appendChild(fragment);

      const pdfEl = container.querySelector('.notecove-pdf');
      expect(pdfEl?.hasAttribute('data-page-count')).toBe(false);
    });
  });

  describe('node properties', () => {
    it('is a block node', () => {
      const nodeType = schema.nodes['notecovePdf'];
      expect(nodeType.spec.group).toContain('block');
    });

    it('is an atom (not editable)', () => {
      const nodeType = schema.nodes['notecovePdf'];
      expect(nodeType.spec.atom).toBe(true);
    });

    it('is draggable', () => {
      const nodeType = schema.nodes['notecovePdf'];
      expect(nodeType.spec.draggable).toBe(true);
    });
  });

  describe('round-trip parse/render', () => {
    it('round-trips through HTML without data loss', () => {
      const nodeType = schema.nodes['notecovePdf'];
      const originalNode = nodeType.create({
        attachmentId: 'abc123def456ghi789jklmno',
        sdId: 'mySdId',
        filename: 'document.pdf',
        pageCount: 3,
      } as NotecovePDFAttrs);

      // Render to HTML
      const serializer = DOMSerializer.fromSchema(schema);
      const fragment = serializer.serializeFragment(
        schema.node('doc', null, [originalNode]).content
      );
      const container = document.createElement('div');
      container.appendChild(fragment);

      // Parse back from HTML
      const pmParser = ProseMirrorDOMParser.fromSchema(schema);
      const reparsedDoc = pmParser.parse(container);

      let parsedAttrs: NotecovePDFAttrs | null = null;
      reparsedDoc.descendants((node) => {
        if (node.type.name === 'notecovePdf') {
          parsedAttrs = node.attrs as NotecovePDFAttrs;
        }
      });

      expect(parsedAttrs).not.toBeNull();
      expect(parsedAttrs!.attachmentId).toBe('abc123def456ghi789jklmno');
      expect(parsedAttrs!.sdId).toBe('mySdId');
      expect(parsedAttrs!.filename).toBe('document.pdf');
      expect(parsedAttrs!.pageCount).toBe(3);
    });
  });
});
