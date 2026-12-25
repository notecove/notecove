/**
 * Tests for RichCommentContent: read-only rendering of a comment's ProseMirror
 * JSON (contentJson), with a fallback to legacy plain-text content.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { RichCommentContent } from '../RichCommentContent';

const mockOpenExternal = jest.fn();
const mockGetByRef = jest.fn();
const mockGetDataUrl = jest.fn();
const mockGetFilePath = jest.fn();
const mockOpenPath = jest.fn();
Object.defineProperty(window, 'electronAPI', {
  value: {
    shell: { openExternal: mockOpenExternal, openPath: mockOpenPath },
    media: { getByRef: mockGetByRef },
    image: { getDataUrl: mockGetDataUrl },
    attachment: { getFilePath: mockGetFilePath },
  },
  writable: true,
});

const theme = createTheme();
const doc = (...content: unknown[]): string => JSON.stringify({ type: 'doc', content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const t = (text: string, marks?: unknown[]) =>
  marks ? { type: 'text', text, marks } : { type: 'text', text };

const renderRich = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

beforeEach(() => {
  mockOpenExternal.mockClear();
  mockGetByRef.mockReset();
  mockGetDataUrl.mockReset();
  mockGetFilePath.mockReset();
  mockOpenPath.mockReset();
});

describe('RichCommentContent', () => {
  describe('legacy fallback', () => {
    it('renders plain content when there is no contentJson', () => {
      renderRich(<RichCommentContent content="legacy text" />);
      expect(screen.getByText('legacy text')).toBeInTheDocument();
    });

    it('renders plain content when contentJson is null', () => {
      renderRich(<RichCommentContent content="legacy text" contentJson={null} />);
      expect(screen.getByText('legacy text')).toBeInTheDocument();
    });

    it('falls back to content when contentJson is malformed', () => {
      renderRich(<RichCommentContent content="still here" contentJson="{nope" />);
      expect(screen.getByText('still here')).toBeInTheDocument();
    });

    it('still turns legacy tokens into mentions', () => {
      renderRich(<RichCommentContent content="hi @alice" />);
      expect(screen.getByText('@alice')).toBeInTheDocument();
    });
  });

  describe('inline marks', () => {
    it('renders bold, italic, strike, underline and code', () => {
      const { container } = renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(
            p(
              t('b', [{ type: 'bold' }]),
              t('i', [{ type: 'italic' }]),
              t('s', [{ type: 'strike' }]),
              t('u', [{ type: 'underline' }]),
              t('c', [{ type: 'code' }])
            )
          )}
        />
      );
      expect(container.querySelector('strong')).toHaveTextContent('b');
      expect(container.querySelector('em')).toHaveTextContent('i');
      expect(container.querySelector('s, del')).toHaveTextContent('s');
      expect(container.querySelector('u')).toHaveTextContent('u');
      expect(container.querySelector('code')).toHaveTextContent('c');
    });

    it('renders hard breaks', () => {
      const { container } = renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(p(t('one'), { type: 'hardBreak' }, t('two')))}
        />
      );
      expect(container.querySelector('br')).toBeInTheDocument();
    });
  });

  describe('links', () => {
    const linked = (href: string) => doc(p(t('click', [{ type: 'link', attrs: { href } }])));

    it('opens https links externally on click', () => {
      renderRich(<RichCommentContent content="" contentJson={linked('https://example.com/x')} />);
      fireEvent.click(screen.getByText('click'));
      expect(mockOpenExternal).toHaveBeenCalledWith('https://example.com/x');
    });

    it('opens mailto links externally', () => {
      renderRich(<RichCommentContent content="" contentJson={linked('mailto:a@b.c')} />);
      fireEvent.click(screen.getByText('click'));
      expect(mockOpenExternal).toHaveBeenCalledWith('mailto:a@b.c');
    });

    it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd'])(
      'renders %s as plain text, not a link',
      (href) => {
        const { container } = renderRich(
          <RichCommentContent content="" contentJson={linked(href)} />
        );
        expect(screen.getByText('click')).toBeInTheDocument();
        expect(container.querySelector('a')).toBeNull();
        fireEvent.click(screen.getByText('click'));
        expect(mockOpenExternal).not.toHaveBeenCalled();
      }
    );
  });

  describe('blocks', () => {
    it('renders headings', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc({ type: 'heading', attrs: { level: 2 }, content: [t('Title')] })}
        />
      );
      expect(screen.getByRole('heading', { level: 2, name: 'Title' })).toBeInTheDocument();
    });

    it('renders bullet and ordered lists', () => {
      const item = (s: string) => ({ type: 'listItem', content: [p(t(s))] });
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(
            { type: 'bulletList', content: [item('a'), item('b')] },
            { type: 'orderedList', content: [item('c')] }
          )}
        />
      );
      expect(screen.getAllByRole('list')).toHaveLength(2);
      expect(screen.getAllByRole('listitem')).toHaveLength(3);
    });

    it('renders task items with their checked state, read-only', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc({
            type: 'taskList',
            content: [
              { type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] },
              { type: 'taskItem', attrs: { checked: false }, content: [p(t('todo'))] },
            ],
          })}
        />
      );
      const boxes = screen.getAllByRole('checkbox');
      expect(boxes).toHaveLength(2);
      expect(boxes[0]).toBeChecked();
      expect(boxes[1]).not.toBeChecked();
      expect(boxes[0]).toBeDisabled();
    });

    it('renders blockquote, code block and horizontal rule', () => {
      const { container } = renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(
            { type: 'blockquote', content: [p(t('quoted'))] },
            { type: 'codeBlock', content: [t('x = 1')] },
            { type: 'horizontalRule' }
          )}
        />
      );
      expect(container.querySelector('blockquote')).toHaveTextContent('quoted');
      expect(container.querySelector('pre')).toHaveTextContent('x = 1');
      expect(container.querySelector('hr')).toBeInTheDocument();
    });

    it('renders tables', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc({
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [p(t('H'))] },
                  { type: 'tableCell', content: [p(t('C'))] },
                ],
              },
            ],
          })}
        />
      );
      expect(screen.getByRole('table')).toBeInTheDocument();
      expect(screen.getByText('H')).toBeInTheDocument();
      expect(screen.getByText('C')).toBeInTheDocument();
    });

    it('degrades unknown nodes to their text instead of failing', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc({ type: 'mysteryBlock', content: [p(t('kept'))] })}
        />
      );
      expect(screen.getByText('kept')).toBeInTheDocument();
    });
  });

  describe('comment tokens inside rich text', () => {
    it('renders @mentions in text nodes', () => {
      renderRich(<RichCommentContent content="" contentJson={doc(p(t('ping @bob now')))} />);
      expect(screen.getByText('@bob')).toBeInTheDocument();
    });

    it('renders note-link chips and opens them via the menu handler', () => {
      const onOpenNote = jest.fn();
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(p(t('see [[abcdefghijklmnopqrstuvwxyz|My Note]]')))}
          onOpenNote={onOpenNote}
        />
      );
      expect(screen.getByRole('button', { name: 'Note link: My Note' })).toBeInTheDocument();
    });

    it('navigates to the note on a single click (GH #67)', () => {
      const onOpenNote = jest.fn();
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(p(t('see [[abcdefghijklmnopqrstuvwxyz|My Note]]')))}
          onOpenNote={onOpenNote}
        />
      );
      fireEvent.click(screen.getByText('My Note'));
      expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', undefined);
    });

    it('renders [[N:id|title]] note-link chips and navigates with the real note id (GH #114)', () => {
      const onOpenNote = jest.fn();
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(p(t('see [[N:abcdefghijklmnopqrstuvwxyz|My Note]]')))}
          onOpenNote={onOpenNote}
        />
      );
      expect(screen.getByText('My Note')).toBeInTheDocument();
      fireEvent.click(screen.getByText('My Note'));
      expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', undefined);
    });

    it('renders [[N:id#heading|title]] note-link chips and navigates with the heading (GH #114)', () => {
      const onOpenNote = jest.fn();
      renderRich(
        <RichCommentContent
          content=""
          contentJson={doc(p(t('see [[N:abcdefghijklmnopqrstuvwxyz#h_abcd1234|My Note#Section]]')))}
          onOpenNote={onOpenNote}
        />
      );
      expect(screen.getByText('My Note#Section')).toBeInTheDocument();
      fireEvent.click(screen.getByText('My Note#Section'));
      expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', 'h_abcd1234');
    });

    it('does not interpret raw HTML in text as markup', () => {
      const { container } = renderRich(
        <RichCommentContent content="" contentJson={doc(p(t('<img src=x onerror=alert(1)>')))} />
      );
      expect(container.querySelector('img')).toBeNull();
      expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    });
  });

  describe('images', () => {
    const imageDoc = (attrs: Record<string, unknown>) => doc({ type: 'notecoveImage', attrs });

    it('loads an attachment image from the media store and shows it with its alt text', async () => {
      mockGetByRef.mockResolvedValue({
        dataUrl: 'data:image/png;base64,AAAA',
        mimeType: 'image/png',
      });
      renderRich(
        <RichCommentContent
          content=""
          contentJson={imageDoc({ imageId: 'notes_n1_att1', sdId: 'sd1', alt: 'a cat' })}
        />
      );
      const img = await screen.findByRole('img', { name: 'a cat' });
      expect(img).toHaveAttribute('src', 'data:image/png;base64,AAAA');
      expect(mockGetByRef).toHaveBeenCalledWith('sd1', 'notes_n1_att1');
    });

    it('falls back to the legacy image store when the media store has no match', async () => {
      mockGetByRef.mockResolvedValue(null);
      mockGetDataUrl.mockResolvedValue('data:image/jpeg;base64,BBBB');
      renderRich(
        <RichCommentContent
          content=""
          contentJson={imageDoc({ imageId: 'legacy-id', sdId: 'sd1', alt: 'old pic' })}
        />
      );
      const img = await screen.findByRole('img', { name: 'old pic' });
      expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,BBBB');
    });

    it('shows a text fallback when the image cannot be loaded', async () => {
      mockGetByRef.mockRejectedValue(new Error('missing'));
      renderRich(
        <RichCommentContent
          content=""
          contentJson={imageDoc({ imageId: 'gone', sdId: 'sd1', alt: 'lost' })}
        />
      );
      await waitFor(() => {
        expect(screen.getByText('Image unavailable: lost')).toBeInTheDocument();
      });
    });

    it('never loads an image node that lacks an id', () => {
      renderRich(<RichCommentContent content="" contentJson={imageDoc({ alt: 'x' })} />);
      expect(mockGetByRef).not.toHaveBeenCalled();
    });
  });

  describe('file attachments (gh#131)', () => {
    const fileDoc = (attrs: Record<string, unknown>) => doc({ type: 'notecoveFile', attrs });

    it('renders a file node as a chip showing its filename and size', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={fileDoc({
            attachmentId: 'att1',
            sdId: 'sd1',
            filename: 'report.pdf',
            mimeType: 'application/pdf',
            size: 2048,
          })}
        />
      );
      expect(screen.getByText('report.pdf')).toBeInTheDocument();
      expect(screen.getByText('2.0 KB')).toBeInTheDocument();
    });

    it('opens the file via shell when the chip is clicked, using itemId/itemType', async () => {
      mockGetFilePath.mockResolvedValue('/tmp/report.pdf');
      mockOpenPath.mockResolvedValue('');
      renderRich(
        <RichCommentContent
          content=""
          contentJson={fileDoc({
            attachmentId: 'att1',
            sdId: 'sd1',
            filename: 'report.pdf',
            mimeType: 'application/pdf',
            size: 2048,
          })}
          itemId="channel-1"
          itemType="channel"
        />
      );
      fireEvent.click(screen.getByText('report.pdf'));
      await waitFor(() => {
        expect(mockGetFilePath).toHaveBeenCalledWith('channel', 'channel-1', 'sd1', 'att1');
      });
      await waitFor(() => {
        expect(mockOpenPath).toHaveBeenCalledWith('/tmp/report.pdf');
      });
    });

    it('does nothing when a file node lacks an attachmentId', () => {
      renderRich(
        <RichCommentContent
          content=""
          contentJson={fileDoc({ sdId: 'sd1', filename: 'x', mimeType: null, size: null })}
        />
      );
      expect(screen.queryByText('x')).not.toBeInTheDocument();
      expect(mockGetFilePath).not.toHaveBeenCalled();
    });
  });
});
