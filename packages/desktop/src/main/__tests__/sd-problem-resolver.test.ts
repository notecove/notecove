/**
 * Tests for resolving storage directories that are missing or were migrated (GH #42).
 * One broken SD must never stop the others from loading.
 */

import {
  resolveSdProblems,
  type SdProblemChoice,
  type SdProblemInfo,
} from '../sd-problem-resolver';

interface Sd {
  id: string;
  name: string;
  path: string;
}
const sd = (id: string): Sd => ({ id, name: `SD ${id}`, path: `/vol/${id}` });

function setup(
  statuses: Record<string, 'ok' | 'missing' | 'frozen'>,
  answer: SdProblemChoice | ((info: SdProblemInfo<Sd>) => SdProblemChoice),
  siblings: Record<string, string> = {}
) {
  const prompts: SdProblemInfo<Sd>[] = [];
  const removed: string[] = [];
  const deps = {
    check: (s: Sd) => Promise.resolve(statuses[s.id] ?? 'ok'),
    findSibling: (s: Sd) => Promise.resolve(siblings[s.id] ?? null),
    prompt: (info: SdProblemInfo<Sd>) => {
      prompts.push(info);
      return Promise.resolve(typeof answer === 'function' ? answer(info) : answer);
    },
    removeFromProfile: (id: string) => {
      removed.push(id);
      return Promise.resolve();
    },
  };
  return { deps, prompts, removed };
}

describe('resolveSdProblems', () => {
  it('does not prompt when every SD is fine', async () => {
    const { deps, prompts } = setup({}, 'skip');
    const r = await resolveSdProblems(deps, [sd('a'), sd('b')]);
    expect(prompts).toEqual([]);
    expect(r.usable.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('skip on a missing SD leaves it out of the session and removes nothing', async () => {
    const { deps, removed } = setup({ a: 'missing' }, 'skip');
    const r = await resolveSdProblems(deps, [sd('a'), sd('b')]);
    expect(r.usable.map((s) => s.id)).toEqual(['b']);
    expect([...r.skipped]).toEqual(['a']);
    expect(removed).toEqual([]);
  });

  it('skip on a frozen SD still loads it, read-only', async () => {
    const { deps } = setup({ a: 'frozen' }, 'skip');
    const r = await resolveSdProblems(deps, [sd('a')]);
    expect(r.usable.map((s) => s.id)).toEqual(['a']);
    expect([...r.frozen]).toEqual(['a']);
    expect(r.skipped.size).toBe(0);
  });

  it('remove drops the SD from the profile', async () => {
    const { deps, removed } = setup({ a: 'missing' }, 'remove');
    const r = await resolveSdProblems(deps, [sd('a'), sd('b')]);
    expect(removed).toEqual(['a']);
    expect(r.usable.map((s) => s.id)).toEqual(['b']);
    expect([...r.removed]).toEqual(['a']);
  });

  it('use-encrypted removes the old SD and reports the path to attach', async () => {
    const { deps, removed } = setup({ a: 'frozen' }, 'use-encrypted', { a: '/vol/a (encrypted)' });
    const r = await resolveSdProblems(deps, [sd('a')]);
    expect(removed).toEqual(['a']);
    expect(r.attach).toEqual([{ from: sd('a'), path: '/vol/a (encrypted)' }]);
    expect(r.usable).toEqual([]);
  });

  it('tells the prompt what it needs: SD, kind and the encrypted sibling', async () => {
    const { deps, prompts } = setup({ a: 'missing' }, 'skip', { a: '/vol/a (encrypted)' });
    await resolveSdProblems(deps, [sd('a')]);
    expect(prompts).toEqual([
      { sd: sd('a'), kind: 'missing', encryptedSibling: '/vol/a (encrypted)' },
    ]);
  });

  it('treats a use-encrypted answer without a sibling as skip', async () => {
    const { deps, removed } = setup({ a: 'missing' }, 'use-encrypted');
    const r = await resolveSdProblems(deps, [sd('a')]);
    expect(removed).toEqual([]);
    expect([...r.skipped]).toEqual(['a']);
  });

  it('a prompt that throws counts as skip and the other SDs are still handled', async () => {
    const { deps, prompts } = setup({ a: 'missing', b: 'missing' }, (info) => {
      if (info.sd.id === 'a') throw new Error('dialog failed');
      return 'remove';
    });
    const r = await resolveSdProblems(deps, [sd('a'), sd('b'), sd('c')]);
    expect(prompts.length).toBe(2);
    expect([...r.skipped]).toEqual(['a']);
    expect([...r.removed]).toEqual(['b']);
    expect(r.usable.map((s) => s.id)).toEqual(['c']);
  });

  it('a failing check never blocks the other SDs', async () => {
    const { deps } = setup({}, 'skip');
    deps.check = (s: Sd) =>
      s.id === 'a' ? Promise.reject(new Error('boom')) : Promise.resolve('ok');
    const r = await resolveSdProblems(deps, [sd('a'), sd('b')]);
    expect(r.usable.map((s) => s.id)).toEqual(['b']);
    expect([...r.skipped]).toEqual(['a']);
  });
});
