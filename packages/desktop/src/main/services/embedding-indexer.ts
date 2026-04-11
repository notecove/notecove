/**
 * Embedding Indexer
 *
 * Background service that computes and stores vector embeddings for
 * note and task sections. Uses content hashing to skip unchanged sections.
 */

import type { DatabaseAdapter } from '@notecove/shared';
import { chunkIntoSections, computeContentHash, MODEL_NAME } from './embedding-service';
import { generateBase32Id } from '@notecove/shared';

export type EmbedFunction = (text: string) => Float32Array | Promise<Float32Array>;

export interface EmbeddingStats {
  embeddedNoteCount: number;
  totalSectionCount: number;
  modelVersion: string;
}

export class EmbeddingIndexer {
  constructor(
    private readonly adapter: DatabaseAdapter,
    private readonly embed: EmbedFunction
  ) {}

  /**
   * Index a single note/task by computing embeddings for each section.
   * Skips sections whose content_hash hasn't changed.
   */
  async indexNote(noteId: string, sdId: string, contentText: string): Promise<void> {
    const sections = chunkIntoSections(contentText);

    if (sections.length === 0) {
      // No content to embed — clean up any existing embeddings
      await this.deleteEmbeddings(noteId);
      return;
    }

    // Fetch existing embeddings (including blobs) BEFORE deleting so we can
    // reuse embeddings for sections whose content hasn't changed.
    const existing = await this.adapter.all<{
      id: string;
      section_index: number;
      content_hash: string;
      embedding: Buffer;
    }>(
      'SELECT id, section_index, content_hash, embedding FROM note_section_embeddings WHERE note_id = ? AND model_version = ?',
      [noteId, MODEL_NAME]
    );

    const existingByIndex = new Map(existing.map((e) => [e.section_index, e]));

    // Delete all existing embeddings — we re-insert (possibly reusing blobs)
    await this.adapter.exec('DELETE FROM note_section_embeddings WHERE note_id = ?', [noteId]);

    const now = Date.now();

    for (const section of sections) {
      const hash = computeContentHash(section.content);
      const existingSection = existingByIndex.get(section.sectionIndex);

      let embeddingBuffer: Buffer;

      if (existingSection && existingSection.content_hash === hash) {
        // Content unchanged — reuse the cached embedding blob
        embeddingBuffer = existingSection.embedding;
      } else {
        // Content changed or new section — compute embedding
        const embedding = await this.embed(section.content);
        embeddingBuffer = Buffer.from(embedding.buffer);
      }

      const id = generateBase32Id();

      await this.adapter.exec(
        `INSERT INTO note_section_embeddings (id, note_id, sd_id, heading, heading_id, section_index, content_hash, model_version, embedding, embedded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          noteId,
          sdId,
          section.heading,
          section.headingId,
          section.sectionIndex,
          hash,
          MODEL_NAME,
          embeddingBuffer,
          now,
        ]
      );
    }
  }

  /**
   * Remove all embeddings for a note/task.
   */
  async deleteEmbeddings(noteId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM note_section_embeddings WHERE note_id = ?', [noteId]);
  }

  /**
   * Get statistics about the embedding index.
   */
  async getEmbeddingStats(): Promise<EmbeddingStats> {
    const noteCount = await this.adapter.get<{ cnt: number }>(
      'SELECT COUNT(DISTINCT note_id) as cnt FROM note_section_embeddings'
    );
    const sectionCount = await this.adapter.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM note_section_embeddings'
    );

    return {
      embeddedNoteCount: noteCount?.cnt ?? 0,
      totalSectionCount: sectionCount?.cnt ?? 0,
      modelVersion: MODEL_NAME,
    };
  }
}
