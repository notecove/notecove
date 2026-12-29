import { APIClient } from '../../client/api-client';
import { getClient } from '../index';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import { getEffectiveTimeoutMs } from '../../config/timeout';
import type { NotecoveConfig } from '../../config/types';

jest.mock('../../client/api-client');
jest.mock('@notecove/shared/constants/instance-registry');
jest.mock('../../config/timeout');

describe('getClient', () => {
  const config = { profileId: 'p1', sharedSecret: 'secret' } as unknown as NotecoveConfig;

  beforeEach(() => {
    jest.clearAllMocks();
    (listInstances as jest.Mock).mockResolvedValue([
      { profileId: 'p1', socketPath: '/tmp/test.sock' },
    ]);
    (isInstanceAlive as jest.Mock).mockReturnValue(true);
    (getEffectiveTimeoutMs as jest.Mock).mockReturnValue(12345);
  });

  it('constructs APIClient with the effective timeout as the third argument', async () => {
    await getClient(config);

    expect(APIClient).toHaveBeenCalledWith('/tmp/test.sock', config, 12345);
  });
});
