/**
 * Tests for cleanup of the throwaway scratch SD from the "Use the Encrypted Copy" startup
 * shortcut (GH #42)
 */

import { setPendingScratchSd, cleanupScratchSdIfPending } from '../sd-scratch-cleanup';

function deps(over: Partial<Parameters<typeof cleanupScratchSdIfPending>[0]> = {}) {
  return {
    countProjects: jest.fn().mockResolvedValue(0),
    countNotes: jest.fn().mockResolvedValue(0),
    removeFromProfile: jest.fn().mockResolvedValue(undefined),
    deleteFolder: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
}

describe('cleanupScratchSdIfPending', () => {
  afterEach(() => setPendingScratchSd(null));

  it('does nothing when no scratch SD is pending', async () => {
    const d = deps();
    await cleanupScratchSdIfPending(d);
    expect(d.removeFromProfile).not.toHaveBeenCalled();
    expect(d.deleteFolder).not.toHaveBeenCalled();
  });

  it('removes a still-empty pending scratch SD from the profile and deletes its folder', async () => {
    setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
    const d = deps();
    await cleanupScratchSdIfPending(d);
    expect(d.removeFromProfile).toHaveBeenCalledWith('scratch-1');
    expect(d.deleteFolder).toHaveBeenCalledWith('/vol/.scratch-123');
  });

  it('leaves a pending scratch SD alone if it has projects', async () => {
    setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
    const d = deps({ countProjects: jest.fn().mockResolvedValue(1) });
    await cleanupScratchSdIfPending(d);
    expect(d.removeFromProfile).not.toHaveBeenCalled();
    expect(d.deleteFolder).not.toHaveBeenCalled();
  });

  it('leaves a pending scratch SD alone if it has notes', async () => {
    setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
    const d = deps({ countNotes: jest.fn().mockResolvedValue(1) });
    await cleanupScratchSdIfPending(d);
    expect(d.removeFromProfile).not.toHaveBeenCalled();
    expect(d.deleteFolder).not.toHaveBeenCalled();
  });

  it('only attempts cleanup once, even if called again before a new scratch SD is set', async () => {
    setPendingScratchSd({ sdId: 'scratch-1', path: '/vol/.scratch-123' });
    const d = deps();
    await cleanupScratchSdIfPending(d);
    await cleanupScratchSdIfPending(d);
    expect(d.removeFromProfile).toHaveBeenCalledTimes(1);
    expect(d.deleteFolder).toHaveBeenCalledTimes(1);
  });
});
