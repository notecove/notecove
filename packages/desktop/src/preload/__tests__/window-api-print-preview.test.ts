/**
 * Tests for the windowApi print-preview methods — task support (gh#104, Phase 3).
 */

const mockInvoke = jest.fn();
const mockOn = jest.fn();
const mockRemoveListener = jest.fn();
const mockSend = jest.fn();

jest.mock('electron', () => ({
  ipcRenderer: {
    invoke: mockInvoke,
    on: mockOn,
    removeListener: mockRemoveListener,
    send: mockSend,
  },
}));

import { windowApi } from '../api/window-api';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('windowApi — print preview', () => {
  it('openPrintPreview invokes window:openPrintPreview with the note id', async () => {
    mockInvoke.mockResolvedValue({ success: true });
    await windowApi.openPrintPreview('note-1');
    expect(mockInvoke).toHaveBeenCalledWith('window:openPrintPreview', 'note-1');
  });

  it('openPrintPreviewForTask invokes window:openPrintPreviewForTask with the task id', async () => {
    mockInvoke.mockResolvedValue({ success: true });
    const result = await windowApi.openPrintPreviewForTask('task-1');
    expect(mockInvoke).toHaveBeenCalledWith('window:openPrintPreviewForTask', 'task-1');
    expect(result).toEqual({ success: true });
  });
});
