import { generateBase32Id } from '@notecove/shared';
import type { DatabaseAdapter } from '@notecove/shared';

export interface NotificationRule {
  id: string;
  projectId: string;
  name: string;
  fromFilterJson: string | null;
  toFilterJson: string | null;
  notifyOnCatchup: boolean;
  enabled: boolean;
  /** True when from/to references a state/type id no longer in the project's board config. */
  broken: boolean;
  createdAt: number;
  updatedAt: number;
}

export type NotificationRuleInput = Omit<
  NotificationRule,
  'id' | 'createdAt' | 'updatedAt' | 'broken'
>;

export interface NotificationRuleUpdate {
  name?: string;
  fromFilterJson?: string | null;
  toFilterJson?: string | null;
  notifyOnCatchup?: boolean;
}

interface NotificationRuleRow {
  id: string;
  project_id: string;
  name: string;
  from_filter_json: string | null;
  to_filter_json: string | null;
  notify_on_catchup: number;
  enabled: number;
  broken: number;
  created_at: number;
  updated_at: number;
}

export class NotificationRuleRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async create(input: NotificationRuleInput): Promise<NotificationRule> {
    const now = Date.now();
    const rule: NotificationRule = {
      id: generateBase32Id(),
      ...input,
      broken: false,
      createdAt: now,
      updatedAt: now,
    };

    await this.adapter.exec(
      `INSERT INTO notification_rules
         (id, project_id, name, from_filter_json, to_filter_json, notify_on_catchup, enabled, broken, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        rule.id,
        rule.projectId,
        rule.name,
        rule.fromFilterJson,
        rule.toFilterJson,
        rule.notifyOnCatchup ? 1 : 0,
        rule.enabled ? 1 : 0,
        rule.broken ? 1 : 0,
        rule.createdAt,
        rule.updatedAt,
      ]
    );

    return rule;
  }

  async listByProject(projectId: string): Promise<NotificationRule[]> {
    const rows = await this.adapter.all<NotificationRuleRow>(
      `SELECT id, project_id, name, from_filter_json, to_filter_json, notify_on_catchup, enabled, broken, created_at, updated_at
       FROM notification_rules
       WHERE project_id = ?
       ORDER BY created_at ASC`,
      [projectId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async update(id: string, patch: NotificationRuleUpdate): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (patch.name !== undefined) {
      sets.push('name = ?');
      params.push(patch.name);
    }
    if (patch.fromFilterJson !== undefined) {
      sets.push('from_filter_json = ?');
      params.push(patch.fromFilterJson);
    }
    if (patch.toFilterJson !== undefined) {
      sets.push('to_filter_json = ?');
      params.push(patch.toFilterJson);
    }
    if (patch.notifyOnCatchup !== undefined) {
      sets.push('notify_on_catchup = ?');
      params.push(patch.notifyOnCatchup ? 1 : 0);
    }

    if (sets.length === 0) return;

    sets.push('updated_at = ?');
    params.push(Date.now());
    params.push(id);

    await this.adapter.exec(
      `UPDATE notification_rules SET ${sets.join(', ')} WHERE id = ?`,
      params
    );
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    await this.adapter.exec(
      `UPDATE notification_rules SET enabled = ?, updated_at = ? WHERE id = ?`,
      [enabled ? 1 : 0, Date.now(), id]
    );
  }

  async setBroken(id: string, broken: boolean): Promise<void> {
    await this.adapter.exec(
      `UPDATE notification_rules SET broken = ?, updated_at = ? WHERE id = ?`,
      [broken ? 1 : 0, Date.now(), id]
    );
  }

  async remove(id: string): Promise<void> {
    await this.adapter.exec(`DELETE FROM notification_rules WHERE id = ?`, [id]);
  }

  private mapRow(r: NotificationRuleRow): NotificationRule {
    return {
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      fromFilterJson: r.from_filter_json,
      toFilterJson: r.to_filter_json,
      notifyOnCatchup: r.notify_on_catchup === 1,
      enabled: r.enabled === 1,
      broken: r.broken === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }
}
