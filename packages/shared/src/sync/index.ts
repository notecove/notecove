/**
 * Sync layer - wire protocol primitives for `notecove link` / `notecove sync-agent`
 */

export {
  encodeFrame,
  tryDecodeFrame,
  FRAME_LENGTH_PREFIX_SIZE,
  FRAME_HEADER_LENGTH_SIZE,
  MAX_FRAME_SIZE,
  type Frame,
} from './frame-protocol.js';
