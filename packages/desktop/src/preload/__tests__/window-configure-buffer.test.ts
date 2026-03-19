/**
 * Tests for the window:configure preload buffer.
 *
 * The buffer captures window:configure IPC events that arrive before React
 * has called onWindowConfigure (i.e. before React's useEffect runs). When
 * onWindowConfigure is eventually called, any buffered config is delivered
 * synchronously and window:configure-ack is sent exactly once.
 */

import { createWindowConfigureBuffer } from '../window-configure-buffer';
import type { WindowConfig } from '../api/window-api';

// ---------------------------------------------------------------------------
// Minimal ipcRenderer-like stub
// ---------------------------------------------------------------------------

type IpcListener = (event: unknown, config: WindowConfig) => void;

function makeIpcStub() {
  const listeners: Record<string, IpcListener[]> = {};
  const sent: string[] = [];

  return {
    on(channel: string, fn: IpcListener) {
      (listeners[channel] ??= []).push(fn);
    },
    removeListener(channel: string, fn: IpcListener) {
      listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== fn);
    },
    send(channel: string) {
      sent.push(channel);
    },
    // Test helper: simulate an incoming IPC event
    emit(channel: string, config: WindowConfig) {
      for (const fn of listeners[channel] ?? []) {
        fn(null, config);
      }
    },
    // Test helper: inspect sent channels
    sent,
    listenerCount(channel: string) {
      return (listeners[channel] ?? []).length;
    },
  };
}

const SAMPLE_CONFIG: WindowConfig = { noteId: 'note-abc', minimal: true };

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createWindowConfigureBuffer', () => {
  describe('config arrives BEFORE onWindowConfigure is called (pool window race)', () => {
    it('buffers the config', () => {
      const ipc = makeIpcStub();
      createWindowConfigureBuffer(ipc);

      ipc.emit('window:configure', SAMPLE_CONFIG);

      // No callback registered yet — nothing should have been called
      expect(ipc.sent).toHaveLength(0);
    });

    it('delivers buffered config synchronously when onWindowConfigure is called', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      ipc.emit('window:configure', SAMPLE_CONFIG);

      const received: WindowConfig[] = [];
      onWindowConfigure((config) => received.push(config));

      expect(received).toHaveLength(1);
      expect(received[0]).toEqual(SAMPLE_CONFIG);
    });

    it('sends window:configure-ack exactly once when buffered config is delivered', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      ipc.emit('window:configure', SAMPLE_CONFIG);
      onWindowConfigure(() => {});

      expect(ipc.sent.filter((c) => c === 'window:configure-ack')).toHaveLength(1);
    });

    it('does NOT send ack at the time of buffering (before callback registered)', () => {
      const ipc = makeIpcStub();
      createWindowConfigureBuffer(ipc);

      ipc.emit('window:configure', SAMPLE_CONFIG);

      // Ack must NOT have been sent yet — React hasn't processed it
      expect(ipc.sent).toHaveLength(0);
    });
  });

  describe('config arrives AFTER onWindowConfigure is called (normal path)', () => {
    it('delivers config via normal IPC listener', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      const received: WindowConfig[] = [];
      onWindowConfigure((config) => received.push(config));

      ipc.emit('window:configure', SAMPLE_CONFIG);

      expect(received).toHaveLength(1);
      expect(received[0]).toEqual(SAMPLE_CONFIG);
    });

    it('sends window:configure-ack exactly once for normal delivery', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      onWindowConfigure(() => {});
      ipc.emit('window:configure', SAMPLE_CONFIG);

      expect(ipc.sent.filter((c) => c === 'window:configure-ack')).toHaveLength(1);
    });

    it('does NOT deliver buffered config a second time if none was buffered', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      const received: WindowConfig[] = [];
      onWindowConfigure((config) => received.push(config));
      ipc.emit('window:configure', SAMPLE_CONFIG);

      expect(received).toHaveLength(1);
    });
  });

  describe('cleanup', () => {
    it('removes IPC listener on cleanup', () => {
      const ipc = makeIpcStub();
      const { onWindowConfigure } = createWindowConfigureBuffer(ipc);

      const cleanup = onWindowConfigure(() => {});
      const countBefore = ipc.listenerCount('window:configure');

      cleanup();

      expect(ipc.listenerCount('window:configure')).toBeLessThan(countBefore);
    });
  });
});
