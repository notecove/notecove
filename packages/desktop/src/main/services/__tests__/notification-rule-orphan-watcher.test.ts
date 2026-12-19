import { randomUUID } from 'node:crypto';
import {
  createTestDatabase,
  cleanupTestDatabase,
  type TestDatabaseContext,
} from '../../database/__tests__/test-utils';
import { ProjectRepository } from '../../database/project-repository';
import { NotificationRuleRepository } from '../../database/notification-rule-repository';
import {
  checkAndAlertForProject,
  wireNotificationRuleOrphanWatcher,
} from '../notification-rule-orphan-watcher';
import { EventBus } from '../../events/event-bus';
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

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('notification-rule-orphan-watcher', () => {
  let dbCtx: TestDatabaseContext;
  let projectRepo: ProjectRepository;
  let ruleRepo: NotificationRuleRepository;
  let projectId: EntityId;

  beforeEach(async () => {
    dbCtx = await createTestDatabase();
    const adapter = dbCtx.db.getAdapter();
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
      states: [{ id: 'state-done', name: 'Done', color: '#111', isTerminal: true, order: 0 }],
      types: [],
    });
    projectId = project.id;
  });

  afterEach(async () => {
    await cleanupTestDatabase(dbCtx);
  });

  describe('checkAndAlertForProject', () => {
    it('marks a newly-broken rule and delivers one alert naming it', async () => {
      const rule = await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });
      await projectRepo.removeState(projectId, 'state-done');

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
      };

      await checkAndAlertForProject(ctx, { deliverBrokenRuleAlert }, projectId);

      const [reloaded] = await ruleRepo.listByProject(projectId);
      expect(reloaded?.broken).toBe(true);
      expect(deliverBrokenRuleAlert).toHaveBeenCalledTimes(1);
      expect(deliverBrokenRuleAlert).toHaveBeenCalledWith(rule.name);
      expect(broadcastToAll).toHaveBeenCalledWith('notification-rule:updated', { projectId });
    });

    it('does not alert when nothing is newly broken', async () => {
      await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
      };

      await checkAndAlertForProject(ctx, { deliverBrokenRuleAlert }, projectId);

      expect(deliverBrokenRuleAlert).not.toHaveBeenCalled();
      expect(broadcastToAll).not.toHaveBeenCalled();
    });
  });

  describe('wireNotificationRuleOrphanWatcher', () => {
    it('re-checks the project when project.state_removed fires and alerts once', async () => {
      const rule = await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });
      await projectRepo.removeState(projectId, 'state-done');

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const eventBus = new EventBus();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
        eventBus,
      };

      wireNotificationRuleOrphanWatcher(ctx, { deliverBrokenRuleAlert });

      eventBus.emit({
        id: randomUUID(),
        type: 'project.state_removed',
        timestamp: new Date().toISOString(),
        source: 'local',
        item: { type: 'project', id: projectId },
        payload: { sdId: 'sd-1', stateId: 'state-done' },
      });

      await flushAsync();

      const [reloaded] = await ruleRepo.listByProject(projectId);
      expect(reloaded?.broken).toBe(true);
      expect(deliverBrokenRuleAlert).toHaveBeenCalledWith(rule.name);
    });

    it('also re-checks on the generic project.modified event (CLI/remote-sync path)', async () => {
      const rule = await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });
      await projectRepo.removeState(projectId, 'state-done');

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const eventBus = new EventBus();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
        eventBus,
      };

      wireNotificationRuleOrphanWatcher(ctx, { deliverBrokenRuleAlert });

      eventBus.emit({
        id: randomUUID(),
        type: 'project.modified',
        timestamp: new Date().toISOString(),
        source: 'local',
        item: { type: 'project', id: projectId },
        payload: { sdId: 'sd-1' },
      });

      await flushAsync();

      const [reloaded] = await ruleRepo.listByProject(projectId);
      expect(reloaded?.broken).toBe(true);
      expect(deliverBrokenRuleAlert).toHaveBeenCalledWith(rule.name);
    });

    it('ignores unrelated event types', async () => {
      await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });
      await projectRepo.removeState(projectId, 'state-done');

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const eventBus = new EventBus();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
        eventBus,
      };

      wireNotificationRuleOrphanWatcher(ctx, { deliverBrokenRuleAlert });

      eventBus.emit({
        id: randomUUID(),
        type: 'note.created',
        timestamp: new Date().toISOString(),
        source: 'local',
        item: { type: 'note', id: 'some-note' },
        payload: {},
      });

      await flushAsync();

      expect(deliverBrokenRuleAlert).not.toHaveBeenCalled();
      const [reloaded] = await ruleRepo.listByProject(projectId);
      expect(reloaded?.broken).toBe(false);
    });

    it('unsubscribes when the returned disposer is called', async () => {
      await ruleRepo.create({
        projectId,
        name: 'Done rule',
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
        notifyOnCatchup: false,
        enabled: true,
      });
      await projectRepo.removeState(projectId, 'state-done');

      const deliverBrokenRuleAlert = jest.fn();
      const broadcastToAll = jest.fn();
      const eventBus = new EventBus();
      const ctx = {
        database: dbCtx.db,
        logger: buildLogger(),
        broadcastToAll,
        eventBus,
      };

      const dispose = wireNotificationRuleOrphanWatcher(ctx, { deliverBrokenRuleAlert });
      dispose();

      eventBus.emit({
        id: randomUUID(),
        type: 'project.state_removed',
        timestamp: new Date().toISOString(),
        source: 'local',
        item: { type: 'project', id: projectId },
        payload: { sdId: 'sd-1', stateId: 'state-done' },
      });

      await flushAsync();

      expect(deliverBrokenRuleAlert).not.toHaveBeenCalled();
    });
  });
});
