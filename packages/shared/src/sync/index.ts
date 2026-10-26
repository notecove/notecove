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

export {
  resolveSdSecret,
  looksLikeRecoveryKey,
  SdSecretResolutionError,
  SD_PASSPHRASE_ENV,
  type SdSecretOptions,
  type SdKeyResolutionIo,
  type KeystoreProvider,
  type SdSecretSource,
  type ResolvedSdSecret,
} from './sd-key-resolution.js';

export {
  MacKeychainProvider,
  LinuxSecretServiceProvider,
  detectKeystoreProvider,
  type ExecFn,
  type ExecResult,
} from './keystore-providers.js';

export { createProcessSdKeyResolutionIo } from './process-sd-key-resolution-io.js';
export { processExec } from './process-exec.js';
