import type { DatabaseAdapter } from '@notecove/shared';
import type { TrustedPeer } from '@notecove/shared';

export class TrustedPeersRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async add(peer: TrustedPeer): Promise<void> {
    await this.adapter.exec(
      `INSERT OR REPLACE INTO trusted_peers
         (instance_id, device_name, shared_sd_keys, approved_at)
       VALUES (?, ?, ?, ?)`,
      [peer.instanceId, peer.deviceName, JSON.stringify(peer.sharedSdKeys), peer.approvedAt]
    );
  }

  async findByInstanceId(instanceId: string): Promise<TrustedPeer | null> {
    const rows = await this.adapter.all<{
      instance_id: string;
      device_name: string;
      shared_sd_keys: string;
      approved_at: number;
    }>(
      `SELECT instance_id, device_name, shared_sd_keys, approved_at
       FROM trusted_peers
       WHERE instance_id = ?`,
      [instanceId]
    );
    if (rows.length === 0) return null;
    return this.mapRow(rows[0]!);
  }

  async listAll(): Promise<TrustedPeer[]> {
    const rows = await this.adapter.all<{
      instance_id: string;
      device_name: string;
      shared_sd_keys: string;
      approved_at: number;
    }>(`SELECT instance_id, device_name, shared_sd_keys, approved_at FROM trusted_peers`);
    return rows.map((r) => this.mapRow(r));
  }

  async remove(instanceId: string): Promise<void> {
    await this.adapter.exec(`DELETE FROM trusted_peers WHERE instance_id = ?`, [instanceId]);
  }

  private mapRow(r: {
    instance_id: string;
    device_name: string;
    shared_sd_keys: string;
    approved_at: number;
  }): TrustedPeer {
    return {
      instanceId: r.instance_id,
      deviceName: r.device_name,
      sharedSdKeys: JSON.parse(r.shared_sd_keys) as string[],
      approvedAt: r.approved_at,
    };
  }
}
