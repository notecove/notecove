/**
 * Type-level tests for IPC contract
 *
 * This file verifies that the typed IPC wrappers correctly enforce
 * channel signatures at compile time. Lines marked with @ts-expect-error
 * MUST fail to compile — if they don't, the type safety is broken.
 *
 * This file is NOT executed at runtime — it's checked by `tsc --noEmit`.
 */

/* eslint-disable @typescript-eslint/no-unused-vars */

import type { IpcMainInvokeEvent } from 'electron';
import type { IPCCommandContract, IPCParams, IPCResult, IPCEventPayload } from '../contract';

// ---------------------------------------------------------------------------
// 1. Type helper tests — verify extraction works
// ---------------------------------------------------------------------------

export function _typeHelpers(): void {
  // IPCParams extracts correct param types
  const loadParams: IPCParams<'note:load'> = ['note-123'];
  const applyUpdateParams: IPCParams<'note:applyUpdate'> = ['note-123', new Uint8Array()];
  void loadParams;
  void applyUpdateParams;

  // IPCResult extracts correct return types
  const createResult: IPCResult<'note:create'> = 'new-note-id';
  const getStateResult: IPCResult<'note:getState'> = new Uint8Array();
  void createResult;
  void getStateResult;
}

// ---------------------------------------------------------------------------
// 2. Invalid channel names should fail
// ---------------------------------------------------------------------------

// @ts-expect-error - 'note:nonexistent' is not a valid channel
type BadChannel = IPCParams<'note:nonexistent'>;

// ---------------------------------------------------------------------------
// 3. Handler signature validation
// ---------------------------------------------------------------------------

export function _handlerSignatures(): void {
  // Correct handler — should compile
  const correctHandler: (
    event: IpcMainInvokeEvent,
    ...args: IPCParams<'note:create'>
  ) => Promise<IPCResult<'note:create'>> = async (_event, _sdId, _folderId, _initialContent) => {
    return 'new-id';
  };
  void correctHandler;

  // @ts-expect-error - Handler returns wrong type (number instead of string)
  const badReturnHandler: (
    event: IpcMainInvokeEvent,
    ...args: IPCParams<'note:create'>
  ) => Promise<IPCResult<'note:create'>> = async (
    _event,
    _sdId,
    _folderId,
    _initialContent
  ) => {
    return 42;
  };
  void badReturnHandler;
}

// ---------------------------------------------------------------------------
// 4. Preload invoke validation
// ---------------------------------------------------------------------------

// Simulate typedInvoke signature for type checking
declare function typedInvoke<C extends keyof IPCCommandContract>(
  channel: C,
  ...args: IPCParams<C>
): Promise<IPCResult<C>>;

export async function _correctInvocations(): Promise<void> {
  await typedInvoke('note:load', 'note-123');
  await typedInvoke('note:unload', 'note-123');
  await typedInvoke('note:applyUpdate', 'note-123', new Uint8Array());
  await typedInvoke('note:applyUpdate', 'note-123', new Uint8Array(), true);
  const noteId: string = await typedInvoke('note:create', 'sd-1', 'folder-1', 'content');
  const state: Uint8Array = await typedInvoke('note:getState', 'note-123');
  void noteId;
  void state;
}

export async function _wrongParamType(): Promise<void> {
  // @ts-expect-error - Wrong param type (number instead of string)
  await typedInvoke('note:load', 123);
}

export async function _missingParam(): Promise<void> {
  // @ts-expect-error - Missing required param
  await typedInvoke('note:create', 'sd-1', 'folder-1');
}

export async function _invalidChannel(): Promise<void> {
  // @ts-expect-error - Invalid channel name
  await typedInvoke('note:doesNotExist');
}

export async function _wrongReturnAssignment(): Promise<void> {
  // @ts-expect-error - Wrong return type assignment (string assigned to number)
  const result: number = await typedInvoke('note:create', 'sd-1', 'folder-1', 'content');
  void result;
}

// ---------------------------------------------------------------------------
// 5. Event contract validation
// ---------------------------------------------------------------------------

export function _eventPayloads(): void {
  const updatedPayload: IPCEventPayload<'note:updated'> = ['note-123', new Uint8Array()];
  const deletedPayload: IPCEventPayload<'note:deleted'> = ['note-123'];
  void updatedPayload;
  void deletedPayload;
}

// @ts-expect-error - Invalid event name
type BadEvent = IPCEventPayload<'note:doesNotExist'>;
