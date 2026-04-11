/**
 * Semantic Search Service
 *
 * Queries note/task section embeddings using cosine similarity (via sqlite-vec)
 * to find semantically relevant content. Returns results ranked by distance.
 */

import type { DatabaseAdapter } from '@notecove/shared';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import type { EmbedFunction } from './embedding-indexer';
import { MODEL_NAME } from './embedding-service';

export interface SemanticSearchResult {
  noteId: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  /** Best-matching section heading (null for intro/untitled sections) */
  heading: string | null;
  /** Kebab-case heading ID for deep-link anchors */
  headingId: string | null;
  /** Cosine distance (0 = identical, 2 = opposite) */
  distance: number;
}

export interface SimilarNoteResult {
  noteId: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  /** Best-matching section heading (null for intro/untitled sections) */
  heading: string | null;
  /** Cosine distance (0 = identical) */
  distance: number;
  /** Number of notes that link to this note (used for link boost) */
  inboundLinkCount: number;
  /** Combined score: higher is better (blends similarity + link popularity) */
  score: number;
  /** Task metadata if this result is a task; undefined for plain notes */
  task?: {
    slug: string;
    stateColor: string;
  };
}

export class SemanticSearchService {
  constructor(
    private readonly adapter: DatabaseAdapter,
    private readonly embed: EmbedFunction
  ) {}

  /**
   * Search for notes/tasks semantically similar to the query text.
   * Returns results ranked by cosine distance (ascending — closest first).
   *
   * Each note appears at most once, using its best-matching section.
   */
  async searchSemantic(query: string, limit = 20): Promise<SemanticSearchResult[]> {
    const queryEmbedding = await this.embed(query);
    const queryBuffer = Buffer.from(queryEmbedding.buffer);

    // Find nearest sections by cosine distance, grouped by note_id (best section wins).
    // We fetch more rows than `limit` to account for multiple sections per note,
    // then deduplicate in JS for clarity and correctness.
    const rows = await this.adapter.all<{
      note_id: string;
      title: string;
      sd_id: string;
      folder_id: string | null;
      created: number;
      modified: number;
      heading: string | null;
      heading_id: string | null;
      distance: number;
    }>(
      `SELECT
        nse.note_id,
        n.title,
        n.sd_id,
        n.folder_id,
        n.created,
        n.modified,
        nse.heading,
        nse.heading_id,
        vec_distance_cosine(vec_f32(nse.embedding), vec_f32(?)) as distance
      FROM note_section_embeddings nse
      INNER JOIN notes n ON nse.note_id = n.id
      WHERE n.deleted = 0
        AND nse.model_version = ?
      ORDER BY distance ASC
      LIMIT ?`,
      [queryBuffer, MODEL_NAME, limit * 3]
    );

    // Deduplicate: keep only the best (lowest distance) section per note
    const seen = new Map<string, SemanticSearchResult>();
    for (const row of rows) {
      if (!seen.has(row.note_id)) {
        seen.set(row.note_id, {
          noteId: row.note_id,
          title: row.title,
          sdId: row.sd_id,
          folderId: row.folder_id,
          created: row.created,
          modified: row.modified,
          heading: row.heading,
          headingId: row.heading_id,
          distance: row.distance,
        });
      }
    }

    // Already sorted by distance from the SQL ORDER BY
    return Array.from(seen.values()).slice(0, limit);
  }

  /**
   * Find notes similar to the given note using its stored embeddings.
   * Results are re-ranked by a combined score that blends cosine similarity
   * with a link-count boost (notes with more inbound links rank higher for
   * equal similarity — a simple PageRank-style importance signal).
   *
   * The current note itself is excluded from results.
   */
  async findSimilarNotes(noteId: string, limit = 10): Promise<SimilarNoteResult[]> {
    // 1. Load the current note's embedding sections from the DB
    const sections = await this.adapter.all<{ embedding: Buffer }>(
      `SELECT embedding FROM note_section_embeddings WHERE note_id = ? AND model_version = ?`,
      [noteId, MODEL_NAME]
    );

    if (sections.length === 0) {
      // Note has no embeddings yet — nothing to compare
      return [];
    }

    // 2. For each section, find the top-(limit*4) nearest neighbours.
    //    We query multiple times and aggregate to cover notes that match on
    //    any section, then deduplicate keeping the best (lowest) distance.
    const LINK_BOOST_ALPHA = 0.15; // tuning constant for link-count boost
    const candidateMap = new Map<
      string,
      {
        noteId: string;
        title: string;
        sdId: string;
        folderId: string | null;
        created: number;
        modified: number;
        heading: string | null;
        distance: number;
        projectSlugPrefix: string | null;
        stateColor: string | null;
      }
    >();

    for (const section of sections) {
      const rows = await this.adapter.all<{
        note_id: string;
        title: string;
        sd_id: string;
        folder_id: string | null;
        created: number;
        modified: number;
        heading: string | null;
        distance: number;
        project_slug_prefix: string | null;
        state_color: string | null;
      }>(
        `SELECT
          nse.note_id,
          n.title,
          n.sd_id,
          n.folder_id,
          n.created,
          n.modified,
          nse.heading,
          vec_distance_cosine(vec_f32(nse.embedding), vec_f32(?)) as distance,
          p.slug_prefix AS project_slug_prefix,
          ps.color AS state_color
        FROM note_section_embeddings nse
        INNER JOIN notes n ON nse.note_id = n.id
        LEFT JOIN tasks t ON t.note_id = n.id
        LEFT JOIN projects p ON p.id = t.project_id
        LEFT JOIN project_states ps ON ps.id = t.state_id AND ps.project_id = t.project_id
        WHERE n.deleted = 0
          AND nse.note_id != ?
          AND nse.model_version = ?
        ORDER BY distance ASC
        LIMIT ?`,
        [section.embedding, noteId, MODEL_NAME, limit * 4]
      );

      for (const row of rows) {
        const existing = candidateMap.get(row.note_id);
        if (!existing || row.distance < existing.distance) {
          candidateMap.set(row.note_id, {
            noteId: row.note_id,
            title: row.title,
            sdId: row.sd_id,
            folderId: row.folder_id,
            created: row.created,
            modified: row.modified,
            heading: row.heading,
            distance: row.distance,
            projectSlugPrefix: row.project_slug_prefix,
            stateColor: row.state_color,
          });
        }
      }
    }

    if (candidateMap.size === 0) return [];

    // 3. Fetch inbound link counts for all candidates in one query
    const candidateIds = Array.from(candidateMap.keys());
    const placeholders = candidateIds.map(() => '?').join(',');

    const linkCounts = await this.adapter.all<{ note_id: string; count: number }>(
      `SELECT target_note_id as note_id, COUNT(*) as count
       FROM note_links
       WHERE target_note_id IN (${placeholders})
       GROUP BY target_note_id`,
      candidateIds
    );

    const linkCountMap = new Map<string, number>();
    for (const row of linkCounts) {
      linkCountMap.set(row.note_id, row.count);
    }

    // 4. Compute combined score for each candidate.
    //    similarity = 1 - distance (higher = more similar)
    //    linkBoost  = log(1 + inboundLinks)
    //    score      = similarity * (1 + alpha * linkBoost)
    const results: SimilarNoteResult[] = Array.from(candidateMap.values()).map((c) => {
      const inboundLinkCount = linkCountMap.get(c.noteId) ?? 0;
      const similarity = 1 - c.distance;
      const linkBoost = Math.log1p(inboundLinkCount);
      const score = similarity * (1 + LINK_BOOST_ALPHA * linkBoost);

      let task: SimilarNoteResult['task'];
      if (c.projectSlugPrefix && c.stateColor) {
        let slug: string;
        try {
          slug = formatTaskSlug(c.projectSlugPrefix, c.noteId, MIN_UNIQUE_PREFIX_LENGTH).short;
        } catch {
          slug = `${c.projectSlugPrefix}-${c.noteId.substring(0, MIN_UNIQUE_PREFIX_LENGTH)}`;
        }
        task = { slug, stateColor: c.stateColor };
      }

      const result: SimilarNoteResult = {
        noteId: c.noteId,
        title: c.title,
        sdId: c.sdId,
        folderId: c.folderId,
        created: c.created,
        modified: c.modified,
        heading: c.heading,
        distance: c.distance,
        inboundLinkCount,
        score,
      };
      if (task) result.task = task;
      return result;
    });

    // 5. Sort by score descending, return top-limit
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }
}
