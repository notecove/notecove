/**
 * useEditorImages Hook Tests
 *
 * Focused on the onError callback surfaced to callers (Finding #7): previously
 * these failure paths only logged to the console and returned silently, leaving
 * users with no indication that a drop/paste/picker action failed.
 */

import { renderHook } from '@testing-library/react';
import { act } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorImages, savePastedImage } from '../useEditorImages';

const mockGetActive = jest.fn();
const mockPickAndSaveForNote = jest.fn();
const mockPickAndSaveForTask = jest.fn();
const mockPickAndSaveForChannel = jest.fn();
const mockSaveForNote = jest.fn();
const mockSaveForTask = jest.fn();
const mockImageSave = jest.fn();
const mockGetPathForFile = jest.fn();
const mockAddFile = jest.fn();

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      sd: { getActive: mockGetActive },
      media: {
        pickAndSaveForNote: mockPickAndSaveForNote,
        pickAndSaveForTask: mockPickAndSaveForTask,
        pickAndSaveForChannel: mockPickAndSaveForChannel,
        saveForNote: mockSaveForNote,
        saveForTask: mockSaveForTask,
      },
      image: { save: mockImageSave },
      getPathForFile: mockGetPathForFile,
      attachment: { addFile: mockAddFile },
    },
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
});

function createMockEditor(dom: HTMLElement): jest.Mocked<Editor> {
  return {
    isDestroyed: false,
    view: {
      dom,
      state: { schema: { nodes: {} }, tr: {} },
      dispatch: jest.fn(),
    },
  } as unknown as jest.Mocked<Editor>;
}

/** A mock editor whose schema/tr are usable enough to exercise node insertion. */
function createMockEditorWithSchema(dom: HTMLElement): jest.Mocked<Editor> {
  const tr: { insert: jest.Mock; replaceSelectionWith: jest.Mock } = {
    insert: jest.fn(() => tr),
    replaceSelectionWith: jest.fn(() => tr),
  };
  return {
    isDestroyed: false,
    view: {
      dom,
      state: {
        schema: {
          nodes: {
            notecoveImage: { create: jest.fn((attrs: unknown) => ({ attrs })) },
            notecoveFile: { create: jest.fn((attrs: unknown) => ({ attrs })) },
          },
        },
        tr,
        doc: { content: { size: 10 } },
      },
      dispatch: jest.fn(),
    },
  } as unknown as jest.Mocked<Editor>;
}

function dispatchDrop(dom: HTMLElement, files: File[]): void {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as unknown as DragEvent;
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: ['Files'],
      files,
      items: files.map((file) => ({ kind: 'file', getAsFile: () => file })),
    },
  });
  dom.dispatchEvent(event);
}

async function pressInsertImagesShortcut(dom: HTMLElement): Promise<void> {
  const event = new KeyboardEvent('keydown', {
    key: 'm',
    ctrlKey: true,
    shiftKey: true,
    bubbles: true,
  });
  await act(async () => {
    dom.dispatchEvent(event);
    // Let the async keydown handler's microtasks settle.
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useEditorImages onError callback', () => {
  it('reports an error when there is no active storage directory', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditor(dom);
    const onError = jest.fn();
    mockGetActive.mockResolvedValue(null);

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'note-1', 'note', onError));

    await pressInsertImagesShortcut(dom);

    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/no active|storage directory/i));
    dom.remove();
  });

  it('reports an error when picking and saving images fails', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditor(dom);
    const onError = jest.fn();
    mockGetActive.mockResolvedValue('sd-1');
    mockPickAndSaveForNote.mockRejectedValue(new Error('disk full'));

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'note-1', 'note', onError));

    await pressInsertImagesShortcut(dom);

    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/failed|couldn't|could not/i));
    dom.remove();
  });

  it('does not throw when onError is omitted', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditor(dom);
    mockGetActive.mockResolvedValue(null);

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'note-1', 'note'));

    await pressInsertImagesShortcut(dom);
    dom.remove();
  });
});

describe('useEditorImages itemType routing (Finding #9a)', () => {
  it('routes the keyboard-shortcut file picker to task storage when itemType is task', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditorWithSchema(dom);
    mockGetActive.mockResolvedValue('sd-1');
    mockPickAndSaveForTask.mockResolvedValue(['tasks_task-1_0']);

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'task-1', 'task'));

    await pressInsertImagesShortcut(dom);

    expect(mockPickAndSaveForTask).toHaveBeenCalledWith('sd-1', 'task-1');
    expect(mockPickAndSaveForNote).not.toHaveBeenCalled();
    expect(editor.view.dispatch).toHaveBeenCalled();
    dom.remove();
  });

  it('routes the keyboard-shortcut file picker to channel storage when itemType is channel (gh#131)', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditorWithSchema(dom);
    mockGetActive.mockResolvedValue('sd-1');
    mockPickAndSaveForChannel.mockResolvedValue(['channels_channel-1_0']);

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'channel-1', 'channel'));

    await pressInsertImagesShortcut(dom);

    expect(mockPickAndSaveForChannel).toHaveBeenCalledWith('sd-1', 'channel-1');
    expect(mockPickAndSaveForNote).not.toHaveBeenCalled();
    expect(mockPickAndSaveForTask).not.toHaveBeenCalled();
    expect(editor.view.dispatch).toHaveBeenCalled();
    dom.remove();
  });

  it('saves a dropped non-image file as a task attachment and inserts a file node', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditorWithSchema(dom);
    mockGetActive.mockResolvedValue('sd-1');
    mockGetPathForFile.mockReturnValue('/tmp/report.pdf');
    mockAddFile.mockResolvedValue({
      attachmentId: 'att-1',
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      size: 1234,
    });

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'task-1', 'task'));

    const file = new File([new Uint8Array([1, 2, 3])], 'report.pdf', {
      type: 'application/pdf',
    });
    await act(async () => {
      dispatchDrop(dom, [file]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockAddFile).toHaveBeenCalledWith(
      'task',
      'task-1',
      'sd-1',
      '/tmp/report.pdf',
      'application/pdf'
    );
    expect(editor.view.dispatch).toHaveBeenCalled();
    dom.remove();
  });

  it('saves a dropped image via savePastedImage, routed to task storage', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditorWithSchema(dom);
    mockGetActive.mockResolvedValue('sd-1');
    mockSaveForTask.mockResolvedValue({ mediaRef: 'tasks_task-1_0' });

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, 'task-1', 'task'));

    const file = new File([new Uint8Array([1, 2, 3])], 'screenshot.png', { type: 'image/png' });
    await act(async () => {
      dispatchDrop(dom, [file]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // The drop handler shares its routing logic with savePastedImage (used
    // by paste), so a dropped image with an itemId goes through saveForTask,
    // never the legacy image.save path.
    expect(mockSaveForTask).toHaveBeenCalledWith(
      'sd-1',
      'task-1',
      expect.any(Uint8Array),
      'image/png',
      'screenshot.png'
    );
    expect(mockImageSave).not.toHaveBeenCalled();
    expect(editor.view.dispatch).toHaveBeenCalled();
    dom.remove();
  });

  it('reports an error for a dropped non-image file when the item has no id yet', async () => {
    const dom = document.createElement('div');
    document.body.appendChild(dom);
    const editor = createMockEditorWithSchema(dom);
    const onError = jest.fn();
    mockGetActive.mockResolvedValue('sd-1');
    mockGetPathForFile.mockReturnValue('/tmp/report.pdf');

    const ref = { current: dom.parentElement as HTMLDivElement };
    renderHook(() => useEditorImages(editor, ref, null, 'task', onError));

    const file = new File([new Uint8Array([1, 2, 3])], 'report.pdf', {
      type: 'application/pdf',
    });
    await act(async () => {
      dispatchDrop(dom, [file]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockAddFile).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/not been saved/i));
    dom.remove();
  });
});

describe('savePastedImage (gh#121 — pasted images must route like drag-and-drop)', () => {
  it('saves to co-located media storage and returns its mediaRef when itemId is set', async () => {
    mockSaveForTask.mockResolvedValue({ mediaRef: 'tasks_task-1_0' });
    const data = new Uint8Array([1, 2, 3]);

    const result = await savePastedImage('sd-1', 'task-1', 'task', data, 'image/png', 'pasted.png');

    expect(mockSaveForTask).toHaveBeenCalledWith('sd-1', 'task-1', data, 'image/png', 'pasted.png');
    expect(mockImageSave).not.toHaveBeenCalled();
    expect(result).toEqual({ imageId: 'tasks_task-1_0' });
  });

  it('saves to co-located media storage for notes too, not just tasks', async () => {
    mockSaveForNote.mockResolvedValue({ mediaRef: 'notes_note-1_0' });
    const data = new Uint8Array([7, 8, 9]);

    const result = await savePastedImage('sd-1', 'note-1', 'note', data, 'image/png', 'pasted.png');

    expect(mockSaveForNote).toHaveBeenCalledWith('sd-1', 'note-1', data, 'image/png', 'pasted.png');
    expect(mockImageSave).not.toHaveBeenCalled();
    expect(result).toEqual({ imageId: 'notes_note-1_0' });
  });

  it('falls back to legacy image storage when itemId is null', async () => {
    mockImageSave.mockResolvedValue({ imageId: 'abc123hash', filename: 'abc123hash.png' });
    const data = new Uint8Array([4, 5, 6]);

    const result = await savePastedImage('sd-1', null, 'note', data, 'image/png', 'pasted.png');

    expect(mockImageSave).toHaveBeenCalledWith('sd-1', data, 'image/png');
    expect(mockSaveForNote).not.toHaveBeenCalled();
    expect(mockSaveForTask).not.toHaveBeenCalled();
    expect(result).toEqual({ imageId: 'abc123hash' });
  });
});
