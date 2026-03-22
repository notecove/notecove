/**
 * Tests for useWindowMode — presentation and speakerNotes window mode detection.
 */

import { renderHook, act } from '@testing-library/react';
import { useWindowMode } from '../useWindowMode';

let windowConfigureListener: ((config: Record<string, unknown>, ack: () => void) => void) | null =
  null;

const mockOnWindowConfigure = jest.fn().mockImplementation((cb) => {
  windowConfigureListener = cb;
  return () => {
    windowConfigureListener = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    window: {
      onWindowConfigure: mockOnWindowConfigure,
    },
  },
});

function setUrlParams(params: Record<string, string>): void {
  const url = new URL('http://localhost/');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL(url.toString()),
  });
}

function clearUrlParams(): void {
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL('http://localhost/'),
  });
}

describe('useWindowMode — presentation URL param', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUrlParams();
    windowConfigureListener = null;
    mockOnWindowConfigure.mockImplementation((cb) => {
      windowConfigureListener = cb;
      return () => {
        windowConfigureListener = null;
      };
    });
  });

  it('enables presentationMode when presentation=true and noteId are set', () => {
    setUrlParams({ presentation: 'true', noteId: 'note-abc' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.presentationMode).toBe(true);
    expect(result.current.presentationNoteId).toBe('note-abc');
  });

  it('does not enable presentationMode without noteId', () => {
    setUrlParams({ presentation: 'true' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.presentationMode).toBe(false);
    expect(result.current.presentationNoteId).toBeNull();
  });

  it('returns false presentationMode by default', () => {
    const { result } = renderHook(() => useWindowMode());

    expect(result.current.presentationMode).toBe(false);
    expect(result.current.presentationNoteId).toBeNull();
  });

  it('sets presentationMode from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ presentation: true, noteId: 'note-ipc' }, jest.fn());
    });

    expect(result.current.presentationMode).toBe(true);
    expect(result.current.presentationNoteId).toBe('note-ipc');
  });
});

describe('useWindowMode — speakerNotes URL param', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUrlParams();
    windowConfigureListener = null;
    mockOnWindowConfigure.mockImplementation((cb) => {
      windowConfigureListener = cb;
      return () => {
        windowConfigureListener = null;
      };
    });
  });

  it('enables speakerNotesMode when speakerNotes=true and noteId are set', () => {
    setUrlParams({ speakerNotes: 'true', noteId: 'note-xyz' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.speakerNotesMode).toBe(true);
    expect(result.current.speakerNotesNoteId).toBe('note-xyz');
  });

  it('does not enable speakerNotesMode without noteId', () => {
    setUrlParams({ speakerNotes: 'true' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.speakerNotesMode).toBe(false);
    expect(result.current.speakerNotesNoteId).toBeNull();
  });

  it('returns false speakerNotesMode by default', () => {
    const { result } = renderHook(() => useWindowMode());

    expect(result.current.speakerNotesMode).toBe(false);
    expect(result.current.speakerNotesNoteId).toBeNull();
  });

  it('sets speakerNotesMode from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ speakerNotes: true, noteId: 'note-ipc-speaker' }, jest.fn());
    });

    expect(result.current.speakerNotesMode).toBe(true);
    expect(result.current.speakerNotesNoteId).toBe('note-ipc-speaker');
  });
});
