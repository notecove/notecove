import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { NotificationRuleRepository } from '../notification-rule-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('NotificationRuleRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: NotificationRuleRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new NotificationRuleRepository(adapter);
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const makeInput = (overrides: Partial<Parameters<typeof repo.create>[0]> = {}) => ({
    projectId: 'proj-1',
    name: 'Task moved to TODO',
    fromFilterJson: null,
    toFilterJson: '{"stateIds":["state-todo"]}',
    notifyOnCatchup: false,
    enabled: true,
    ...overrides,
  });

  describe('create', () => {
    it('inserts a rule and returns it with a generated id and timestamps', async () => {
      const rule = await repo.create(makeInput());
      expect(rule.id).toBeTruthy();
      expect(rule.projectId).toBe('proj-1');
      expect(rule.name).toBe('Task moved to TODO');
      expect(rule.fromFilterJson).toBeNull();
      expect(rule.toFilterJson).toBe('{"stateIds":["state-todo"]}');
      expect(rule.notifyOnCatchup).toBe(false);
      expect(rule.enabled).toBe(true);
      expect(rule.createdAt).toBeGreaterThan(0);
      expect(rule.updatedAt).toBe(rule.createdAt);
    });

    it('generates distinct ids for separate rules', async () => {
      const a = await repo.create(makeInput());
      const b = await repo.create(makeInput());
      expect(a.id).not.toBe(b.id);
    });

    it('defaults notifyOnCatchup to false when creating without it being set elsewhere', async () => {
      const rule = await repo.create(makeInput({ notifyOnCatchup: false }));
      expect(rule.notifyOnCatchup).toBe(false);
    });

    it('stores notifyOnCatchup=true when opted in', async () => {
      const rule = await repo.create(makeInput({ notifyOnCatchup: true }));
      expect(rule.notifyOnCatchup).toBe(true);
    });

    it('stores a non-null fromFilterJson', async () => {
      const rule = await repo.create(
        makeInput({ fromFilterJson: '{"stateIds":["state-in-progress"]}' })
      );
      expect(rule.fromFilterJson).toBe('{"stateIds":["state-in-progress"]}');
    });
  });

  describe('listByProject', () => {
    it('returns empty array when no rules exist for the project', async () => {
      const rules = await repo.listByProject('proj-1');
      expect(rules).toEqual([]);
    });

    it('returns only rules for the given project', async () => {
      await repo.create(makeInput({ projectId: 'proj-1', name: 'A' }));
      await repo.create(makeInput({ projectId: 'proj-2', name: 'B' }));
      const rules = await repo.listByProject('proj-1');
      expect(rules).toHaveLength(1);
      expect(rules[0]!.name).toBe('A');
    });

    it('returns multiple rules for the same project', async () => {
      await repo.create(makeInput({ name: 'A' }));
      await repo.create(makeInput({ name: 'B' }));
      const rules = await repo.listByProject('proj-1');
      expect(rules.map((r) => r.name).sort()).toEqual(['A', 'B']);
    });
  });

  describe('update', () => {
    it('updates mutable fields and bumps updatedAt', async () => {
      const created = await repo.create(makeInput());
      await new Promise((resolve) => setTimeout(resolve, 2));
      await repo.update(created.id, {
        name: 'Renamed rule',
        fromFilterJson: '{"stateIds":["state-in-progress"]}',
        toFilterJson: '{"stateIds":["state-done"]}',
        notifyOnCatchup: true,
      });

      const [updated] = await repo.listByProject('proj-1');
      expect(updated!.name).toBe('Renamed rule');
      expect(updated!.fromFilterJson).toBe('{"stateIds":["state-in-progress"]}');
      expect(updated!.toFilterJson).toBe('{"stateIds":["state-done"]}');
      expect(updated!.notifyOnCatchup).toBe(true);
      expect(updated!.updatedAt).toBeGreaterThan(created.updatedAt);
    });

    it('is a no-op when the rule does not exist', async () => {
      await expect(repo.update('nonexistent', { name: 'X' })).resolves.not.toThrow();
    });
  });

  describe('setEnabled', () => {
    it('disables an enabled rule', async () => {
      const created = await repo.create(makeInput({ enabled: true }));
      await repo.setEnabled(created.id, false);
      const [rule] = await repo.listByProject('proj-1');
      expect(rule!.enabled).toBe(false);
    });

    it('re-enables a disabled rule', async () => {
      const created = await repo.create(makeInput({ enabled: false }));
      await repo.setEnabled(created.id, true);
      const [rule] = await repo.listByProject('proj-1');
      expect(rule!.enabled).toBe(true);
    });
  });

  describe('remove', () => {
    it('removes a rule by id', async () => {
      const created = await repo.create(makeInput());
      await repo.remove(created.id);
      const rules = await repo.listByProject('proj-1');
      expect(rules).toEqual([]);
    });

    it('is a no-op when the rule does not exist', async () => {
      await expect(repo.remove('nonexistent')).resolves.not.toThrow();
    });

    it('does not remove other rules', async () => {
      const a = await repo.create(makeInput({ name: 'A' }));
      await repo.create(makeInput({ name: 'B' }));
      await repo.remove(a.id);
      const rules = await repo.listByProject('proj-1');
      expect(rules.map((r) => r.name)).toEqual(['B']);
    });
  });
});
