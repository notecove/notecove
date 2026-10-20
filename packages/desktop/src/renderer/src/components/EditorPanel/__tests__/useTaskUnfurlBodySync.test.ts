/**
 * useTaskUnfurlBodySync Hook Tests (GH #57, Step 6)
 *
 * Tests for the hook that loads a task's body into a Yjs doc for the read-only embedded
 * editor shown inside an unfurled task-link card, and keeps it live via note:updated.
 */

import { renderHook, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { useTaskUnfurlBodySync } from '../useTaskUnfurlBodySync';
import { flushPromises } from '../../../__tests__/test-utils';

const mockElectronAPI = {
  note: {
    loadAndGetState: jest.fn(),
    onUpdated: jest.fn(() => jest.fn()),
    unload: jest.fn().mockResolvedValue(undefined),
  },
};

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: mockElectronAPI,
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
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

// A real (if content-free) Yjs update, as the IPC layer always produces - not the
// zero-length `Uint8Array()` placeholder used below, which Y.applyUpdate cannot decode.
const emptyUpdate = (): Uint8Array => Y.encodeStateAsUpdate(new Y.Doc());

// Yjs's XmlFragment overrides toString() to render its content as text, but its .d.ts doesn't
// declare that override, so eslint's no-base-to-string sees only the inherited Object signature.
// eslint-disable-next-line @typescript-eslint/no-base-to-string
const docText = (yDoc: Y.Doc): string => yDoc.getXmlFragment('content').toString();

describe('useTaskUnfurlBodySync', () => {
  it('loads the task body and applies it to the Y.Doc on mount', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(updateWithText('Hello body'));

    renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));

    await waitFor(() => {
      expect(mockElectronAPI.note.loadAndGetState).toHaveBeenCalledWith(taskId);
    });
    await flushPromises();

    expect(docText(yDoc)).toContain('Hello body');
  });

  it('subscribes to note:updated and applies matching remote updates to the Y.Doc', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(emptyUpdate());

    renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));
    await flushPromises();

    expect(mockElectronAPI.note.onUpdated).toHaveBeenCalledTimes(1);
    const handler = (mockElectronAPI.note.onUpdated as jest.Mock).mock.calls[0][0] as (
      noteId: string,
      update: Uint8Array
    ) => void;

    handler(taskId, updateWithText('Remote edit'));
    expect(docText(yDoc)).toContain('Remote edit');
  });

  it('ignores note:updated events for a different note id', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(emptyUpdate());

    renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));
    await flushPromises();

    const handler = (mockElectronAPI.note.onUpdated as jest.Mock).mock.calls[0][0] as (
      noteId: string,
      update: Uint8Array
    ) => void;

    handler('some-other-task', updateWithText('Should not apply'));
    expect(docText(yDoc)).not.toContain('Should not apply');
  });

  it('unsubscribes and unloads the note on unmount', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    const unsubscribe = jest.fn();
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(emptyUpdate());
    mockElectronAPI.note.onUpdated.mockReturnValue(unsubscribe);

    const { unmount } = renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));
    await flushPromises();

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(mockElectronAPI.note.unload).toHaveBeenCalledWith(taskId);
  });

  it('does not apply a late-arriving load result after unmount', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    let resolveLoad: (state: Uint8Array) => void = () => {};
    mockElectronAPI.note.loadAndGetState.mockReturnValue(
      new Promise<Uint8Array>((resolve) => {
        resolveLoad = resolve;
      })
    );

    const { unmount } = renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));
    unmount();

    resolveLoad(updateWithText('Too late'));
    await flushPromises();

    expect(docText(yDoc)).not.toContain('Too late');
  });

  it('does not crash (unhandled rejection) when the loaded state is not a valid Yjs update', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    // A zero-length buffer is not a decodable Yjs update; Y.applyUpdate throws on it.
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(new Uint8Array());

    renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));

    await flushPromises();
    // Reaching this line without the test process crashing is the assertion.
  });

  it('does not crash (unhandled rejection) when a remote update is not a valid Yjs update', async () => {
    const taskId = 'task-123';
    const yDoc = new Y.Doc();
    mockElectronAPI.note.loadAndGetState.mockResolvedValue(emptyUpdate());

    renderHook(() => useTaskUnfurlBodySync(taskId, yDoc));
    await flushPromises();

    const handler = (mockElectronAPI.note.onUpdated as jest.Mock).mock.calls[0][0] as (
      noteId: string,
      update: Uint8Array
    ) => void;

    expect(() => handler(taskId, new Uint8Array())).not.toThrow();
  });
});
