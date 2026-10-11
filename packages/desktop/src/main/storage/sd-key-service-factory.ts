/**
 * Builds the SdKeyService for a profile. Shared by app startup and the profile picker so the
 * key cache location and registry wiring can't drift apart.
 */

import { join } from 'path';
import { app, safeStorage } from 'electron';
import type { FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { getSdKeyRegistry } from './sd-file-system';
import { SdKeyService } from './sd-key-service';

export function createSdKeyService(opts: {
  profileId: string;
  sdFs: FileSystemAdapter;
}): SdKeyService {
  return new SdKeyService({
    crypto: new NodeCryptoProvider(),
    registry: getSdKeyRegistry(),
    safeStorage,
    cacheDir: join(app.getPath('userData'), 'profiles', opts.profileId, 'sd-keys'),
    sdFs: opts.sdFs,
  });
}
