import {
  createTestDatabase,
  cleanupTestDatabase,
  type TestDatabaseContext,
} from '../../database/__tests__/test-utils';
import { ProjectRepository } from '../../database/project-repository';
import { NotificationRuleRepository } from '../../database/notification-rule-repository';
import { checkOrphanedRulesForProject } from '../notification-rule-orphan-checker';
import type { EntityId, Logger } from '@notecove/shared';
import { LogLevel } from '@notecove/shared';

function buildLogger(): Logger {
  return {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    setLevel: jest.fn(),
    getLevel: jest.fn().mockReturnValue(LogLevel.Debug),
  };
}

describe('checkOrphanedRulesForProject', () => {
  let ctx: TestDatabaseContext;
  let projectRepo: ProjectRepository;
  let ruleRepo: NotificationRuleRepository;
  let projectId: EntityId;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    const adapter = ctx.db.getAdapter();
    projectRepo = new ProjectRepository(adapter);
    ruleRepo = new NotificationRuleRepository(adapter);

    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      ['sd-1', 'Test SD', '/test/path', 'sd-1', Date.now(), 1]
    );

    const project = await projectRepo.createProject({
      name: 'Test Project',
      slugPrefix: 'TEST',
      sdId: 'sd-1' as EntityId,
      states: [
        { id: 'state-todo', name: 'Todo', color: '#000', isTerminal: false, order: 0 },
        { id: 'state-done', name: 'Done', color: '#111', isTerminal: true, order: 1 },
      ],
      types: [{ id: 'type-bug', name: 'Bug', order: 0 }],
    });
    projectId = project.id;
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('does nothing when every referenced state/type still exists', async () => {
    const rule = await ruleRepo.create({
      projectId,
      name: 'Done rule',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    const result = await checkOrphanedRulesForProject(
      ruleRepo,
      projectRepo,
      projectId,
      buildLogger()
    );

    expect(result.newlyBroken).toEqual([]);
    const [reloaded] = await ruleRepo.listByProject(projectId);
    expect(reloaded?.id).toBe(rule.id);
    expect(reloaded?.broken).toBe(false);
  });

  it('flags an enabled rule as broken and reports it once when its state is removed', async () => {
    const rule = await ruleRepo.create({
      projectId,
      name: 'Done rule',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    await projectRepo.removeState(projectId, 'state-done');

    const result = await checkOrphanedRulesForProject(
      ruleRepo,
      projectRepo,
      projectId,
      buildLogger()
    );

    expect(result.newlyBroken).toHaveLength(1);
    expect(result.newlyBroken[0]?.id).toBe(rule.id);

    const [reloaded] = await ruleRepo.listByProject(projectId);
    expect(reloaded?.broken).toBe(true);
  });

  it('fires exactly one notification-worthy result even when the deleted state is referenced by both from and to', async () => {
    const rule = await ruleRepo.create({
      projectId,
      name: 'Round trip rule',
      fromFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    await projectRepo.removeState(projectId, 'state-done');

    const result = await checkOrphanedRulesForProject(
      ruleRepo,
      projectRepo,
      projectId,
      buildLogger()
    );

    expect(result.newlyBroken).toHaveLength(1);
    expect(result.newlyBroken[0]?.id).toBe(rule.id);
  });

  it('leaves a rule that does not reference the removed state/type untouched', async () => {
    const rule = await ruleRepo.create({
      projectId,
      name: 'Todo rule',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-todo'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    await projectRepo.removeState(projectId, 'state-done');

    const result = await checkOrphanedRulesForProject(
      ruleRepo,
      projectRepo,
      projectId,
      buildLogger()
    );

    expect(result.newlyBroken).toEqual([]);
    const [reloaded] = await ruleRepo.listByProject(projectId);
    expect(reloaded?.id).toBe(rule.id);
    expect(reloaded?.broken).toBe(false);
  });

  it('does not re-report a rule that is already flagged broken from a prior check', async () => {
    await ruleRepo.create({
      projectId,
      name: 'Done rule',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    await projectRepo.removeState(projectId, 'state-done');

    await checkOrphanedRulesForProject(ruleRepo, projectRepo, projectId, buildLogger());
    const second = await checkOrphanedRulesForProject(
      ruleRepo,
      projectRepo,
      projectId,
      buildLogger()
    );

    expect(second.newlyBroken).toEqual([]);
  });

  it('un-flags a rule as no longer broken once the referenced state exists again', async () => {
    const rule = await ruleRepo.create({
      projectId,
      name: 'Done rule',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
    });

    await projectRepo.removeState(projectId, 'state-done');
    await checkOrphanedRulesForProject(ruleRepo, projectRepo, projectId, buildLogger());

    await projectRepo.addState(projectId, {
      id: 'state-done',
      name: 'Done',
      color: '#111',
      isTerminal: true,
    });

    await checkOrphanedRulesForProject(ruleRepo, projectRepo, projectId, buildLogger());

    const [reloaded] = await ruleRepo.listByProject(projectId);
    expect(reloaded?.id).toBe(rule.id);
    expect(reloaded?.broken).toBe(false);
  });
});
