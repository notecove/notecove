/**
 * Reference Repository
 *
 * SQLite cache operations for bibliographic reference records.
 * The CRDT (ReferenceDoc) is the source of truth;
 * this repository maintains a SQLite mirror for fast queries.
 *
 * Storage: per-item sharded CRDT at {SD}/references/{a}/{b}/{id}/logs/
 */

import type { DatabaseAdapter } from '@notecove/shared';

/** Row shape for the references SQLite cache table */
export interface ReferenceCache {
  id: string;
  sdId: string;
  citekey: string;
  title: string;
  authorsJson: string;
  year: number | null;
  abstract: string;
  journal: string;
  doi: string;
  url: string;
  type: string;
  tagsJson: string;
  sourceFile: string;
  created: number;
  modified: number;
  deleted: boolean;
}

/** Raw row from SQLite */
interface ReferenceRow {
  id: string;
  sd_id: string;
  citekey: string;
  title: string;
  authors_json: string;
  year: number | null;
  abstract: string;
  journal: string;
  doi: string;
  url: string;
  type: string;
  tags_json: string;
  source_file: string;
  created: number;
  modified: number;
  deleted: number;
}

export class ReferenceRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async upsertReference(ref: ReferenceCache): Promise<void> {
    await this.adapter.exec(
      `INSERT OR REPLACE INTO reference_cache (id, sd_id, citekey, title, authors_json, year, abstract, journal, doi, url, type, tags_json, source_file, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ref.id,
        ref.sdId,
        ref.citekey,
        ref.title,
        ref.authorsJson,
        ref.year,
        ref.abstract,
        ref.journal,
        ref.doi,
        ref.url,
        ref.type,
        ref.tagsJson,
        ref.sourceFile,
        ref.created,
        ref.modified,
        ref.deleted ? 1 : 0,
      ]
    );
  }

  async getReference(id: string): Promise<ReferenceCache | null> {
    const row = await this.adapter.get<ReferenceRow>(`SELECT * FROM reference_cache WHERE id = ?`, [
      id,
    ]);
    return row ? this.mapRow(row) : null;
  }

  async getReferenceByCitekey(sdId: string, citekey: string): Promise<ReferenceCache | null> {
    const row = await this.adapter.get<ReferenceRow>(
      `SELECT * FROM reference_cache WHERE sd_id = ? AND citekey = ? AND deleted = 0`,
      [sdId, citekey]
    );
    return row ? this.mapRow(row) : null;
  }

  async getReferenceByDoi(sdId: string, doi: string): Promise<ReferenceCache | null> {
    if (!doi) return null;
    const row = await this.adapter.get<ReferenceRow>(
      `SELECT * FROM reference_cache WHERE sd_id = ? AND doi = ? AND deleted = 0`,
      [sdId, doi]
    );
    return row ? this.mapRow(row) : null;
  }

  async getReferencesForSD(
    sdId: string,
    options?: { includeDeleted?: boolean }
  ): Promise<ReferenceCache[]> {
    const includeDeleted = options?.includeDeleted ?? false;
    const sql = includeDeleted
      ? `SELECT * FROM reference_cache WHERE sd_id = ? ORDER BY modified DESC`
      : `SELECT * FROM reference_cache WHERE sd_id = ? AND deleted = 0 ORDER BY modified DESC`;
    const rows = await this.adapter.all<ReferenceRow>(sql, [sdId]);
    return rows.map((row) => this.mapRow(row));
  }

  async deleteReference(id: string, modifiedAt: number): Promise<void> {
    await this.adapter.exec(`UPDATE reference_cache SET deleted = 1, modified = ? WHERE id = ?`, [
      modifiedAt,
      id,
    ]);
  }

  private mapRow(row: ReferenceRow): ReferenceCache {
    return {
      id: row.id,
      sdId: row.sd_id,
      citekey: row.citekey,
      title: row.title,
      authorsJson: row.authors_json,
      year: row.year,
      abstract: row.abstract,
      journal: row.journal,
      doi: row.doi,
      url: row.url,
      type: row.type,
      tagsJson: row.tags_json,
      sourceFile: row.source_file,
      created: row.created,
      modified: row.modified,
      deleted: row.deleted !== 0,
    };
  }
}
