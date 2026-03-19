/**
 * SlideContentRenderer Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SlideContentRenderer } from '../SlideContentRenderer';
import type { JSONContent } from '@tiptap/core';

describe('SlideContentRenderer', () => {
  describe('basic nodes', () => {
    it('renders a paragraph', () => {
      const nodes: JSONContent[] = [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] },
      ];
      render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Hello world')).toBeInTheDocument();
    });

    it('renders bold text', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Bold', marks: [{ type: 'bold' }] }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('strong')).toBeInTheDocument();
    });

    it('renders a bullet list', () => {
      const nodes: JSONContent[] = [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item one' }] }],
            },
          ],
        },
      ];
      render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Item one')).toBeInTheDocument();
    });
  });

  describe('notecoveImage rendering', () => {
    it('renders an image when data URL is provided in imageDataUrls map', () => {
      const nodes: JSONContent[] = [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'img-1',
            sdId: 'sd-1',
            alt: 'My image',
            caption: '',
            width: null,
            linkHref: null,
          },
        },
      ];
      const imageDataUrls = new Map([['img-1', 'data:image/png;base64,abc']]);
      const { container } = render(
        <SlideContentRenderer nodes={nodes} imageDataUrls={imageDataUrls} />
      );
      const img = container.querySelector('img');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'data:image/png;base64,abc');
      expect(img).toHaveAttribute('alt', 'My image');
    });

    it('renders nothing for an image with no data URL in the map', () => {
      const nodes: JSONContent[] = [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'img-missing',
            sdId: 'sd-1',
            alt: '',
            caption: '',
            width: null,
            linkHref: null,
          },
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('img')).not.toBeInTheDocument();
    });

    it('renders a caption when provided', () => {
      const nodes: JSONContent[] = [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'img-1',
            sdId: 'sd-1',
            alt: '',
            caption: 'A nice photo',
            width: null,
            linkHref: null,
          },
        },
      ];
      const imageDataUrls = new Map([['img-1', 'data:image/png;base64,abc']]);
      render(<SlideContentRenderer nodes={nodes} imageDataUrls={imageDataUrls} />);
      expect(screen.getByText('A nice photo')).toBeInTheDocument();
    });

    it('does not render a caption element when caption is empty', () => {
      const nodes: JSONContent[] = [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'img-1',
            sdId: 'sd-1',
            alt: '',
            caption: '',
            width: null,
            linkHref: null,
          },
        },
      ];
      const imageDataUrls = new Map([['img-1', 'data:image/png;base64,abc']]);
      const { container } = render(
        <SlideContentRenderer nodes={nodes} imageDataUrls={imageDataUrls} />
      );
      expect(container.querySelector('figcaption')).not.toBeInTheDocument();
    });
  });
});
