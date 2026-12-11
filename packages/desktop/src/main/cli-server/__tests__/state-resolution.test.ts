/**
 * @jest-environment node
 */

import { resolveStateByNameOrId, StateNotFoundError } from '../state-resolution';

const states = [
  { id: 'todo', name: 'To Do' },
  { id: 'doing', name: 'Doing' },
  { id: 'done-state', name: 'Done!' },
];

function makeProjectRepo() {
  return {
    getStates: jest.fn().mockResolvedValue(states),
  };
}

describe('resolveStateByNameOrId', () => {
  it('resolves by exact ID match', async () => {
    const projectRepo = makeProjectRepo();
    const result = await resolveStateByNameOrId('proj-1', 'doing', projectRepo);
    expect(result).toBe('doing');
  });

  it('resolves by case-insensitive exact name match', async () => {
    const projectRepo = makeProjectRepo();
    const result = await resolveStateByNameOrId('proj-1', 'TO DO', projectRepo);
    expect(result).toBe('todo');
  });

  it('resolves by normalized name match when exact name match fails', async () => {
    const projectRepo = makeProjectRepo();
    // "Done!" normalizes to "done" (punctuation stripped) - match a value that
    // only agrees after normalization, e.g. different punctuation/casing.
    const result = await resolveStateByNameOrId('proj-1', 'done', projectRepo);
    expect(result).toBe('done-state');
  });

  it('throws StateNotFoundError with the attempted value and valid state names when nothing matches', async () => {
    const projectRepo = makeProjectRepo();

    await expect(resolveStateByNameOrId('proj-1', 'Bogus', projectRepo)).rejects.toThrow(
      StateNotFoundError
    );

    try {
      await resolveStateByNameOrId('proj-1', 'Bogus', projectRepo);
      throw new Error('expected resolveStateByNameOrId to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(StateNotFoundError);
      const message = (err as Error).message;
      expect(message).toContain('Bogus');
      expect(message).toContain('To Do');
      expect(message).toContain('Doing');
      expect(message).toContain('Done!');
    }
  });
});
