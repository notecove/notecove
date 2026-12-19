/**
 * Notification Pipeline
 *
 * Wires NotificationEvaluator matches (from evaluateTaskNotification()) into
 * MatchCoalescingBuffer and NotificationDeliveryService, so a burst of matching
 * mutations produces at most one OS notification, with a working
 * click-to-open-task via the injected onNavigate callback.
 */

import type { Logger } from '@notecove/shared';
import { MatchCoalescingBuffer, type RecentNotificationMatch } from './match-coalescing-buffer';
import { NotificationDeliveryService } from './notification-delivery-service';
import type { NotificationMatch, NotificationNavigationTarget } from './notification-evaluator';
import type { HandlerContext } from '../ipc/handlers/types';

const DEFAULT_WINDOW_MS = 5000;

export interface NotificationPipelineOptions {
  logger: Logger;
  onNavigate: (target: NotificationNavigationTarget) => void;
  windowMs?: number;
}

export class NotificationPipeline {
  private readonly buffer: MatchCoalescingBuffer;
  private readonly deliveryService: NotificationDeliveryService;

  constructor(options: NotificationPipelineOptions) {
    this.deliveryService = new NotificationDeliveryService({
      logger: options.logger,
      onNavigate: options.onNavigate,
    });
    this.buffer = new MatchCoalescingBuffer((batch) => this.deliveryService.deliver(batch), {
      logger: options.logger,
      windowMs: options.windowMs ?? DEFAULT_WINDOW_MS,
    });
  }

  /** Feed matches found by evaluateTaskNotification() into the coalescing buffer. */
  feed(matches: NotificationMatch[]): void {
    for (const match of matches) {
      this.buffer.add(match);
    }
  }

  /** One-time alert for a rule that just became broken (references a deleted state/type). */
  deliverBrokenRuleAlert(ruleName: string): void {
    this.deliveryService.deliverBrokenRuleAlert(ruleName);
  }

  /** Most recent matches first, for the Recent Notifications settings view. */
  getRecentMatches(): RecentNotificationMatch[] {
    return this.buffer.getRecentMatches();
  }

  dispose(): void {
    this.buffer.dispose();
  }
}

// Module-level singleton, set once from index.ts once HandlerContext is available,
// mirroring the setCLIServerContext/handlerContext pattern in cli-server.ts. Lets
// call sites that only have a NotificationMatch[] (cli-server.ts, sd-watcher-callbacks.ts)
// feed the pipeline without threading a HandlerContext through them.
let sharedPipeline: NotificationPipeline | undefined;

export function setNotificationPipeline(pipeline: NotificationPipeline | undefined): void {
  if (sharedPipeline && sharedPipeline !== pipeline) {
    sharedPipeline.dispose();
  }
  sharedPipeline = pipeline;
}

/** Feed matches found by evaluateTaskNotification() into the shared pipeline, if set. */
export function feedNotificationMatches(matches: NotificationMatch[]): void {
  sharedPipeline?.feed(matches);
}

/** Most recent matches from the shared pipeline, if set; empty otherwise. */
export function getRecentNotificationMatches(): RecentNotificationMatch[] {
  return sharedPipeline?.getRecentMatches() ?? [];
}

/**
 * Builds the shared NotificationPipeline and wires its click-to-navigate callback to
 * openOrFocusProjectWindowForTask. Extracted out of index.ts's app.whenReady() block so it
 * can be unit tested; imports project-handlers.js lazily (not as a top-level import) since
 * this module is reachable from the headless daemon's entry points, and project-handlers.ts
 * has a top-level `import ... from 'electron'` that must not load there
 * (see check-headless-electron-imports.ts).
 */
export async function wireNotificationPipeline(
  ctx: HandlerContext,
  logger: Logger
): Promise<NotificationPipeline> {
  const { openOrFocusProjectWindowForTask } = await import('../ipc/handlers/project-handlers.js');
  const pipeline = new NotificationPipeline({
    logger,
    onNavigate: (target) => {
      openOrFocusProjectWindowForTask(ctx, target.projectId, target.taskId).catch((err) => {
        logger.error(
          '[Notifications] Failed to open/focus project window for task',
          err instanceof Error ? err : undefined
        );
      });
    },
  });
  setNotificationPipeline(pipeline);
  return pipeline;
}
