/**
 * Tests for TaskUnfurlBodyEditor: the read-only embedded body editor rendered inside an
 * unfurled task-link card (GH #57, Step 6).
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import * as Y from 'yjs';
import { TaskUnfurlBodyEditor } from '../TaskUnfurlBodyEditor';
import { flushPromises } from '../../../__tests__/test-utils';

const mockElectronAPI = {
  note: {
    loadAndGetState: jest.fn(),
    onUpdated: jest.fn(() => jest.fn()),
    unload: jest.fn().mockResolvedValue(undefined),
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// jsdom has no layout; ProseMirror's scrollIntoView/positioning needs these.
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(() => {
  jest.clearAllMocks();
  mockElectronAPI.note.loadAndGetState.mockResolvedValue(Y.encodeStateAsUpdate(new Y.Doc()));
  mockElectronAPI.note.onUpdated.mockReturnValue(jest.fn());
});

function updateWithText(text: string): Uint8Array {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');
  const paragraph = new Y.XmlElement('paragraph');
  const xmlText = new Y.XmlText();
  xmlText.insert(0, text);
  paragraph.insert(0, [xmlText]);
  fragment.insert(0, [paragraph]);
  return Y.encodeStateAsUpdate(doc);
}

describe('TaskUnfurlBodyEditor', () => {
  it('loads the task body via loadAndGetState and renders it read-only', async () => {
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(updateWithText('Loaded body text'));

    render(<TaskUnfurlBodyEditor taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText('Loaded body text')).toBeInTheDocument();
    });
    expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalledWith('task-1');

    const proseMirror = document.querySelector('.ProseMirror');
    expect(proseMirror).toHaveAttribute('contenteditable', 'false');
  });

  it('exposes an accessible name instead of TipTap default role="textbox"', async () => {
    render(<TaskUnfurlBodyEditor taskId="task-1" />);
    await flushPromises();

    const proseMirror = document.querySelector('.ProseMirror');
    expect(proseMirror).not.toHaveAttribute('role', 'textbox');
    expect(proseMirror).toHaveAttribute('aria-label');
  });

  it('live-updates when note:updated fires for this task', async () => {
    render(<TaskUnfurlBodyEditor taskId="task-1" />);
    await flushPromises();

    const handler = (mockElectronAPI.note.onUpdated as jest.Mock).mock.calls[0][0] as (
      noteId: string,
      update: Uint8Array
    ) => void;
    handler('task-1', updateWithText('Live update'));

    await waitFor(() => {
      expect(screen.getByText('Live update')).toBeInTheDocument();
    });
  });

  it('tears down fully on unmount: unsubscribes and calls note.unload', async () => {
    const unsubscribe = jest.fn();
    mockElectronAPI.note.onUpdated.mockReturnValue(unsubscribe);

    const { unmount } = render(<TaskUnfurlBodyEditor taskId="task-1" />);
    await flushPromises();

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(mockElectronAPI.note.unload).toHaveBeenCalledWith('task-1');
    expect(document.querySelector('.ProseMirror')).toBeNull();
  });
});
