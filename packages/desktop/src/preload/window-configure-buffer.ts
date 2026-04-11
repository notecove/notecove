/**
 * Window configure buffer
 *
 * Captures `window:configure` IPC events that arrive before React has called
 * `onWindowConfigure` (i.e. before React's useEffect has run). This closes the
 * race condition where a pool window is claimed and `window:configure` is sent
 * before the renderer's React app has mounted.
 *
 * Usage: call `createWindowConfigureBuffer(ipcRenderer)` once at preload load
 * time to get the `onWindowConfigure` function that replaces the naive listener.
 */

import type { WindowConfig } from './api/window-api';

/** Minimal ipcRenderer interface required by the buffer (enables unit testing). */
interface IpcRendererLike {
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
  send(channel: string): void;
}

interface WindowConfigureBuffer {
  /**
   * Register a React callback to receive `window:configure` events.
   * If a config was already received before this call, it is delivered
   * synchronously. The callback receives both the config and an `ack` function
   * — the caller must call `ack()` after committing the config to the DOM so
   * that the main process knows it is safe to show the window.
   * Returns a cleanup function to remove the listener.
   */
  onWindowConfigure: (callback: (config: WindowConfig, ack: () => void) => void) => () => void;
}

export function createWindowConfigureBuffer(ipc: IpcRendererLike): WindowConfigureBuffer {
  let bufferedConfig: WindowConfig | null = null;
  let callbackRegistered = false;

  // Early IPC listener: captures config before React mounts.
  // Does NOT send ack — deferring until the callback is registered and
  // the config is actually committed to the DOM by React.
  const earlyListener = (_event: unknown, config: WindowConfig): void => {
    if (!callbackRegistered) {
      bufferedConfig = config;
    }
    // If callbackRegistered is true, the normal listener (registered by
    // onWindowConfigure) will fire on the same event and handle it.
  };
  ipc.on('window:configure', earlyListener as Parameters<IpcRendererLike['on']>[1]);

  function onWindowConfigure(
    callback: (config: WindowConfig, ack: () => void) => void
  ): () => void {
    callbackRegistered = true;
    ipc.removeListener('window:configure', earlyListener as Parameters<IpcRendererLike['on']>[1]);

    const sendAck = (): void => {
      ipc.send('window:configure-ack');
    };

    // Deliver any config that arrived before React mounted
    if (bufferedConfig !== null) {
      const config = bufferedConfig;
      bufferedConfig = null;
      callback(config, sendAck);
    }

    // Register the normal ongoing listener for future events
    const listener = (_event: unknown, config: WindowConfig): void => {
      callback(config, sendAck);
    };
    ipc.on('window:configure', listener as Parameters<IpcRendererLike['on']>[1]);

    return () => {
      ipc.removeListener('window:configure', listener as Parameters<IpcRendererLike['on']>[1]);
    };
  }

  return { onWindowConfigure };
}
