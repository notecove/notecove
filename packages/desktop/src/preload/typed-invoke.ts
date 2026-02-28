/**
 * Typed ipcRenderer.invoke() wrapper for the preload layer.
 *
 * Provides compile-time validation that channel names and parameter types
 * match the IPCCommandContract.
 *
 * Usage:
 *   const result = await typedInvoke('note:load', noteId);
 *                                                 ^^ string (typed!)
 *   // result is void (inferred from contract)
 */

import { ipcRenderer } from 'electron';
import type { IPCCommandContract, IPCParams, IPCResult } from '../main/ipc/contract';

/**
 * Type-safe ipcRenderer.invoke() wrapper.
 * Channel names and params are validated against IPCCommandContract.
 * Return type is inferred from the contract.
 */
export function typedInvoke<C extends keyof IPCCommandContract>(
  channel: C,
  ...args: IPCParams<C>
): Promise<IPCResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IPCResult<C>>;
}
