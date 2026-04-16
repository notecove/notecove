/**
 * EventLogSink
 *
 * Subscribes to an EventBus and persists events whose type appears in the
 * PERSISTED_EVENT_TYPES allowlist into the `event_log` table via
 * EventLogRepository. Used to power the Activity Log feature.
 *
 * Events excluded from persistence:
 *   - smart_folder.* — too noisy; membership changes fire many times per mutation
 *   - sync.completed — coarse-grained; underlying note/task events already logged
 *
 * Errors from the repository are caught and logged; a failing insert never
 * prevents other EventBus subscribers from receiving the event. The EventBus
 * itself also catches synchronous subscriber errors, but we intentionally
 * double-guard here since insert() is async.
 */
import type { EventBus } from './event-bus.js';
import type { NotecoveEvent } from './event-types.js';
import type { EventLogRepository } from '../database/event-log-repository.js';

export const PERSISTED_EVENT_TYPES: Set<string> = new Set([
  'note.created',
  'note.modified',
  'note.deleted',
  'note.opened',
  'task.created',
  'task.modified',
  'task.deleted',
  'task.state_changed',
  'task.opened',
  'folder.created',
  'folder.renamed',
  'folder.deleted',
  'folder.moved',
  'folder.reordered',
  'folder.updated',
  'folder.modified',
  'project.created',
  'project.modified',
  'project.deleted',
  'project.restored',
  'project.state_added',
  'project.state_updated',
  'project.state_removed',
  'project.type_added',
  'project.type_updated',
  'project.type_removed',
  'project.board_added',
  'project.board_updated',
  'project.board_deleted',
  'comment.thread_added',
  'comment.reply_added',
  'comment.thread_updated',
  'storage_dir.updated',
]);

interface Logger {
  error(message: string, ...args: unknown[]): void;
}

export class EventLogSink {
  constructor(
    private readonly repo: EventLogRepository,
    private readonly logger?: Logger
  ) {}

  /**
   * Subscribe to the bus. Returns an unsubscribe function.
   */
  subscribe(bus: EventBus): () => void {
    return bus.on('*', (event) => {
      this.handle(event);
    });
  }

  private handle(event: NotecoveEvent): void {
    if (!PERSISTED_EVENT_TYPES.has(event.type)) return;
    this.repo.insert(event).catch((err: unknown) => {
      const log = this.logger ?? console;
      log.error('[EventLogSink] failed to persist event', event.type, err);
    });
  }
}
