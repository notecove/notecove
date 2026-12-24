/**
 * Notification Delivery Service
 *
 * Turns a coalesced batch of NotificationMatch results (from MatchCoalescingBuffer) into a
 * single OS-level notification via Electron's Notification API, following the existing
 * pattern in pomodoro-handlers.ts (Notification.isSupported() guard, new Notification(...).show()).
 * One notification per batch, never one per match, so a burst of matching mutations doesn't
 * spam the user. Clicking it navigates to a task via the injected onNavigate callback.
 */

import type { Logger } from '@notecove/shared';
import type { CoalescedBatch } from './match-coalescing-buffer';
import { navigationTargetFor, type NotificationNavigationTarget } from './notification-evaluator';

export type { NotificationNavigationTarget } from './notification-evaluator';

export interface NotificationDeliveryServiceOptions {
  logger: Logger;
  /** Called with the project and task id when the user clicks the notification. */
  onNavigate: (target: NotificationNavigationTarget) => void;
}

export class NotificationDeliveryService {
  constructor(private readonly options: NotificationDeliveryServiceOptions) {}

  deliver(batch: CoalescedBatch): void {
    const { matches } = batch;
    if (matches.length === 0) return;

    // Required lazily, not as a top-level import: this module is reachable from the
    // headless daemon's entry points, which must not pull in Electron's native
    // Notification binding at module-load time (see check-headless-electron-imports.ts).
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- see comment above
    const { Notification } = require('electron') as typeof import('electron');

    if (!Notification.isSupported()) {
      this.options.logger.debug(
        '[NotificationDeliveryService] Notification not supported, skipping',
        {
          matchCount: matches.length,
        }
      );
      return;
    }

    const { title, body } = this.buildContent(batch);
    const notification = new Notification({ title, body });
    // Ambiguous for a multi-task batch; opening the first match's task is the simplest
    // well-defined choice until a richer multi-task notification UI exists.
    const targetMatch = matches[0];
    notification.on('click', () => {
      if (targetMatch) {
        this.options.onNavigate(navigationTargetFor(targetMatch));
      }
    });
    // focus-ok: an OS notification banner, not a window; it does not take focus
    notification.show();
  }

  /** One-time alert fired when a rule's from/to filter starts referencing a deleted state/type. */
  deliverBrokenRuleAlert(ruleName: string): void {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- see comment in deliver()
    const { Notification } = require('electron') as typeof import('electron');

    if (!Notification.isSupported()) {
      this.options.logger.debug(
        '[NotificationDeliveryService] Notification not supported, skipping broken-rule alert',
        { ruleName }
      );
      return;
    }

    const notification = new Notification({
      title: ruleName,
      body: `This rule now references a deleted state or type and will no longer match.`,
    });
    // focus-ok: an OS notification banner, not a window; it does not take focus
    notification.show();
  }

  private buildContent(batch: CoalescedBatch): { title: string; body: string } {
    const { matches } = batch;

    const [firstMatch] = matches;
    if (matches.length === 1 && firstMatch) {
      return { title: firstMatch.rule.name, body: `Task ${firstMatch.taskId}` };
    }

    const ruleNames = [...new Set(matches.map((m) => m.rule.name))];
    const [firstRuleName] = ruleNames;
    if (ruleNames.length === 1 && firstRuleName) {
      return { title: firstRuleName, body: `${matches.length} tasks matched` };
    }

    return {
      title: 'NoteCove notifications',
      body: `${matches.length} tasks matched ${ruleNames.length} rules`,
    };
  }
}
