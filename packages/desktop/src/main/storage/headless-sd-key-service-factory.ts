/**
 * Builds the HeadlessSdKeyService for the ELECTRON_RUN_AS_NODE=1 daemon. No `electron`
 * import anywhere in this module or its dependencies — see `headless-sd-key-service.ts`
 * for why that matters and what this intentionally does not do (no local cache).
 */

import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import {
  detectKeystoreProvider,
  processExec,
  createProcessSdKeyResolutionIo,
} from '@notecove/shared';
import { getSdKeyRegistry, getSdFileSystem } from './sd-file-system';
import { HeadlessSdKeyService } from './headless-sd-key-service';

export function createHeadlessSdKeyService(): HeadlessSdKeyService {
  return new HeadlessSdKeyService({
    crypto: new NodeCryptoProvider(),
    registry: getSdKeyRegistry(),
    sdFs: getSdFileSystem(),
    io: createProcessSdKeyResolutionIo(),
    keystore: detectKeystoreProvider(processExec),
  });
}
