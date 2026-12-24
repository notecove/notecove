import type { PeerMessage } from './types.js';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodePeerMessage(msg: PeerMessage): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(msg));
}

export function decodePeerMessage(data: Uint8Array): PeerMessage {
  return JSON.parse(new TextDecoder().decode(data)) as PeerMessage;
}

export function encodeBytes(bytes: Uint8Array): string {
  return uint8ToBase64(bytes);
}

export function decodeBytes(base64: string): Uint8Array {
  return base64ToUint8(base64);
}
