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

  describe('underline mark', () => {
    it('renders underlined text with <u> element', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Underlined', marks: [{ type: 'underline' }] }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('u')).toBeInTheDocument();
      expect(container.querySelector('u')).toHaveTextContent('Underlined');
    });
  });

  describe('heading elements', () => {
    it('renders h2 for level-2 heading', () => {
      const nodes: JSONContent[] = [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Section title' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('h2')).toBeInTheDocument();
      expect(container.querySelector('h2')).toHaveTextContent('Section title');
    });

    it('renders h3 for level-3 heading', () => {
      const nodes: JSONContent[] = [
        {
          type: 'heading',
          attrs: { level: 3 },
          content: [{ type: 'text', text: 'Subsection' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('h3')).toBeInTheDocument();
    });

    it('does not render headings as <p> elements', () => {
      const nodes: JSONContent[] = [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Not a paragraph' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      // Should be h2, not p
      expect(container.querySelector('h2')).toBeInTheDocument();
      // The paragraph rendered by the heading should not be a plain <p>
      const paragraphs = container.querySelectorAll('p');
      // There should be no <p> for the heading content
      const headingP = Array.from(paragraphs).find((p) => p.textContent === 'Not a paragraph');
      expect(headingP).toBeUndefined();
    });
  });

  describe('table rendering', () => {
    it('renders a table element', () => {
      const nodes: JSONContent[] = [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name' }] }],
                },
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Age' }] }],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alice' }] }],
                },
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: '30' }] }],
                },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('table')).toBeInTheDocument();
      expect(container.querySelector('tr')).toBeInTheDocument();
      expect(container.querySelector('th')).toBeInTheDocument();
      expect(container.querySelector('td')).toBeInTheDocument();
      expect(screen.getByText('Name')).toBeInTheDocument();
      expect(screen.getByText('Alice')).toBeInTheDocument();
    });

    it('renders colspan and rowspan attributes on table cells', () => {
      const nodes: JSONContent[] = [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  attrs: { colspan: 2, rowspan: 1 },
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Merged' }] }],
                },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      const td = container.querySelector('td');
      expect(td).toHaveAttribute('colspan', '2');
    });
  });

  describe('syntax highlighting in code blocks', () => {
    it('renders code block with hljs CSS classes when language is specified', () => {
      const nodes: JSONContent[] = [
        {
          type: 'codeBlock',
          attrs: { language: 'javascript' },
          content: [{ type: 'text', text: 'const x = 1' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('pre')).toBeInTheDocument();
      // The mock lowlight wraps the first word in hljs-keyword span
      expect(container.querySelector('.hljs-keyword')).toBeInTheDocument();
    });

    it('renders code block without hljs classes when no language is specified', () => {
      const nodes: JSONContent[] = [
        {
          type: 'codeBlock',
          attrs: {},
          content: [{ type: 'text', text: 'plain text code' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('pre')).toBeInTheDocument();
      expect(screen.getByText('plain text code')).toBeInTheDocument();
    });

    it('injects a <style> block for hljs colors', () => {
      const nodes: JSONContent[] = [
        {
          type: 'codeBlock',
          attrs: { language: 'typescript' },
          content: [{ type: 'text', text: 'let y = 2' }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      const style = container.querySelector('style');
      expect(style).toBeInTheDocument();
      expect(style?.textContent).toContain('hljs-keyword');
    });
  });

  describe('link mark (URL chip) rendering', () => {
    it('renders a link mark as a chip showing the domain', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'https://github.com',
              marks: [{ type: 'link', attrs: { href: 'https://github.com', displayMode: 'chip' } }],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('a')).toBeInTheDocument();
      expect(container.querySelector('a')).toHaveAttribute('href', 'https://github.com');
      expect(container.querySelector('a')?.textContent).toContain('github.com');
    });

    it('shows oEmbed title from linkTitles map instead of raw URL', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'https://github.com/owner/repo',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://github.com/owner/repo', displayMode: 'chip' },
                },
              ],
            },
          ],
        },
      ];
      const linkTitles = new Map([['https://github.com/owner/repo', 'My Cool Repo']]);
      const { container } = render(<SlideContentRenderer nodes={nodes} linkTitles={linkTitles} />);
      expect(container.querySelector('a')?.textContent).toContain('My Cool Repo');
      // Raw URL should not be visible
      expect(container.querySelector('a')?.textContent).not.toContain(
        'https://github.com/owner/repo'
      );
    });

    it('renders favicon image in chip when linkFavicons map has a matching domain', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'https://github.com/owner/repo',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://github.com/owner/repo', displayMode: 'chip' },
                },
              ],
            },
          ],
        },
      ];
      const linkFavicons = new Map([['github.com', 'data:image/png;base64,favicon']]);
      const { container } = render(
        <SlideContentRenderer nodes={nodes} linkFavicons={linkFavicons} />
      );
      const img = container.querySelector('a img');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'data:image/png;base64,favicon');
    });

    it('does not render favicon image when no linkFavicons entry for domain', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'https://github.com/owner/repo',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://github.com/owner/repo', displayMode: 'chip' },
                },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('a img')).not.toBeInTheDocument();
    });

    it('falls back to domain when text is a URL and no linkTitles entry', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'https://github.com/owner/repo',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://github.com/owner/repo', displayMode: 'chip' },
                },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('a')?.textContent).toContain('github.com');
      expect(container.querySelector('a')?.textContent).not.toContain(
        'https://github.com/owner/repo'
      );
    });

    it('renders custom label text as-is when text differs from URL', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Click here',
              marks: [
                { type: 'link', attrs: { href: 'https://example.com/page', displayMode: 'auto' } },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('a')).toBeInTheDocument();
      expect(container.querySelector('a')?.textContent).toContain('Click here');
    });

    it('renders a link mark in link mode as a plain anchor', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Visit us',
              marks: [
                { type: 'link', attrs: { href: 'https://example.com', displayMode: 'link' } },
              ],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.querySelector('a')).toBeInTheDocument();
      expect(screen.getByText('Visit us')).toBeInTheDocument();
    });
  });

  describe('taskItem (checkbox) rendering', () => {
    it('renders an unchecked task item with a checkbox indicator', () => {
      const nodes: JSONContent[] = [
        {
          type: 'bulletList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: 'unchecked' },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Do laundry' }] }],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Do laundry')).toBeInTheDocument();
      expect(container.querySelector('li')).toBeInTheDocument();
    });

    it('renders a checked task item with strikethrough styling', () => {
      const nodes: JSONContent[] = [
        {
          type: 'bulletList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: 'checked' },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Buy groceries' }] }],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Buy groceries')).toBeInTheDocument();
      // Checked items should have line-through on the content wrapper
      const contentSpan = container.querySelector('li span[style*="line-through"]');
      expect(contentSpan).toBeInTheDocument();
    });

    it('renders a nope task item with strikethrough styling', () => {
      const nodes: JSONContent[] = [
        {
          type: 'bulletList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: 'nope' },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Skip this task' }] }],
            },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Skip this task')).toBeInTheDocument();
      const contentSpan = container.querySelector('li span[style*="line-through"]');
      expect(contentSpan).toBeInTheDocument();
    });
  });

  describe('oEmbed unfurl card rendering', () => {
    it('renders an unfurl card with title and description', () => {
      const nodes: JSONContent[] = [
        {
          type: 'oembedUnfurl',
          attrs: {
            url: 'https://example.com',
            title: 'Example Page',
            description: 'A great page',
            providerName: 'Example',
            thumbnailUrl: null,
            isLoading: false,
            error: null,
          },
        },
      ];
      render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Example Page')).toBeInTheDocument();
      expect(screen.getByText('A great page')).toBeInTheDocument();
      expect(screen.getByText('Example')).toBeInTheDocument();
    });

    it('renders a thumbnail image when thumbnailUrl is provided', () => {
      const nodes: JSONContent[] = [
        {
          type: 'oembedUnfurl',
          attrs: {
            url: 'https://youtube.com/watch?v=abc',
            title: 'Cool Video',
            description: null,
            providerName: 'YouTube',
            thumbnailUrl: 'https://img.youtube.com/thumbnail.jpg',
            isLoading: false,
            error: null,
          },
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      const img = container.querySelector('img');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'https://img.youtube.com/thumbnail.jpg');
    });

    it('renders a fallback plain link when no title and no data', () => {
      const nodes: JSONContent[] = [
        {
          type: 'oembedUnfurl',
          attrs: {
            url: 'https://example.com',
            title: null,
            description: null,
            providerName: null,
            thumbnailUrl: null,
            isLoading: false,
            error: null,
          },
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      const link = container.querySelector('a');
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute('href', 'https://example.com');
    });

    it('renders nothing when isLoading is true and no url', () => {
      const nodes: JSONContent[] = [
        {
          type: 'oembedUnfurl',
          attrs: {
            url: null,
            title: null,
            description: null,
            providerName: null,
            thumbnailUrl: null,
            isLoading: true,
            error: null,
          },
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      // The content div (second child after <style>) should be empty
      const contentDiv = container.querySelector('div');
      expect(contentDiv?.textContent).toBe('');
    });
  });

  describe('task link rendering', () => {
    const taskId = 'abcdefghijklmnopqrstuvwxyz'; // 26-char base32

    it('renders a task link chip with live title and state color from taskData', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[T:${taskId}|Old Title]]` }],
        },
      ];
      const taskData = new Map([[taskId, { title: 'Live Title', stateColor: '#22c55e' }]]);
      render(<SlideContentRenderer nodes={nodes} taskData={taskData} />);
      expect(screen.getByText('Live Title')).toBeInTheDocument();
    });

    it('renders a task link split by a code mark as one chip with the code part as <code>', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: `[[T:${taskId}|Review: ` },
            { type: 'text', text: 'meta tag --from', marks: [{ type: 'code' }] },
            { type: 'text', text: ' moves]]' },
          ],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      expect(container.textContent).not.toContain('[[T:');
      expect(container.querySelector('code')?.textContent).toBe('meta tag --from');
      expect(container.textContent).toContain('Review: meta tag --from moves');
    });

    it('falls back to embedded title when taskId is not in taskData', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[T:${taskId}|Embedded Title]]` }],
        },
      ];
      render(<SlideContentRenderer nodes={nodes} />);
      expect(screen.getByText('Embedded Title')).toBeInTheDocument();
    });

    it('renders task link chip alongside surrounding text', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `See [[T:${taskId}|My Task]] for details` }],
        },
      ];
      const taskData = new Map([[taskId, { title: 'My Task', stateColor: '#6b7280' }]]);
      const { container } = render(<SlideContentRenderer nodes={nodes} taskData={taskData} />);
      const p = container.querySelector('p');
      expect(p?.textContent).toContain('See');
      expect(screen.getByText('My Task')).toBeInTheDocument();
      expect(p?.textContent).toContain('for details');
    });
  });

  describe('note link rendering', () => {
    const noteId = 'abcdefghijklmnopqrstuvwxyz'; // 26-char base32

    it('renders a note link chip with live title from noteTitles', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[${noteId}|Old Note Title]]` }],
        },
      ];
      const noteTitles = new Map([[noteId, 'Live Note Title']]);
      const { container } = render(<SlideContentRenderer nodes={nodes} noteTitles={noteTitles} />);
      // Title is in a span alongside the emoji — check textContent
      const chip = container.querySelector('span');
      expect(chip?.textContent).toContain('Live Note Title');
    });

    it('falls back to embedded title when noteId is not in noteTitles', () => {
      const nodes: JSONContent[] = [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `[[${noteId}|Embedded Note Title]]` }],
        },
      ];
      const { container } = render(<SlideContentRenderer nodes={nodes} />);
      const chip = container.querySelector('span');
      expect(chip?.textContent).toContain('Embedded Note Title');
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
