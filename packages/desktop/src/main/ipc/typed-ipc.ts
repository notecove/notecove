/**
 * Typed IPC wrappers
 *
 * Provides type-safe versions of ipcMain.handle() and ipcRenderer.invoke() // adr-lint-ignore: ipc-namespace
 * that validate channel names and signatures against IPCCommandContract.
 *
 * Usage (main process):
 *   typedHandle('note:load', async (_event, noteId) => { ... });
 *                                         ^^ string (typed!)
 *
 * Usage (preload):
 *   typedInvoke('note:load', noteId);
 *               ^^ autocomplete! Return type inferred.
 */

import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import type { IPCCommandContract, IPCParams, IPCResult } from './contract';

/**
 * Type-safe ipcMain.handle() wrapper.
 * Enforces that the handler's parameter and return types match the contract.
 */
export function typedHandle<C extends keyof IPCCommandContract>(
  channel: C,
  handler: (event: IpcMainInvokeEvent, ...args: IPCParams<C>) => Promise<IPCResult<C>>
): void {
  ipcMain.handle(channel, handler as (...args: unknown[]) => unknown);
}

/**
 * Type-safe ipcMain.removeHandler() wrapper.
 */
export function typedRemoveHandler<C extends keyof IPCCommandContract>(channel: C): void {
  ipcMain.removeHandler(channel);
}
