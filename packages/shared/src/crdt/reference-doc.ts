/**
 * CRDT document for a single reference record
 *
 * Per-item non-singleton doc sharded under `{SD}/references/{a}/{b}/{id}/logs/`
 * Uses a single Y.Map<unknown> named 'metadata' for all fields.
 * Array fields (authors, tags) are JSON-stringified since Y.Map values must be
 * primitives or Y types.
 */

import * as Y from 'yjs';
import type { UpdateOrigin } from './update-origin.js';

export type ReferenceType =
  | 'article'
  | 'book'
  | 'inproceedings'
  | 'misc'
  | 'phdthesis'
  | 'techreport';

export interface ReferenceRecord {
  id: string;
  sdId: string;
  citekey: string;
  title: string;
  authors: string[];
  year: number | null;
  abstract: string;
  journal: string;
  doi: string;
  url: string;
  type: ReferenceType;
  tags: string[];
  sourceFile: string;
  created: number;
  modified: number;
  deleted: boolean;
}

export type CreateReferenceInput = Omit<ReferenceRecord, 'created' | 'modified' | 'deleted'>;

export type UpdateReferenceInput = Partial<
  Pick<
    ReferenceRecord,
    | 'citekey'
    | 'title'
    | 'authors'
    | 'year'
    | 'abstract'
    | 'journal'
    | 'doi'
    | 'url'
    | 'type'
    | 'tags'
    | 'sourceFile'
  >
>;

/**
 * CRDT document for a single reference record.
 * Wraps a Y.Doc with a single 'metadata' Y.Map.
 */
export class ReferenceDoc {
  readonly doc: Y.Doc;
  private readonly metadata: Y.Map<unknown>;

  constructor(existingDoc?: Y.Doc) {
    this.doc = existingDoc ?? new Y.Doc();
    this.metadata = this.doc.getMap('metadata');
  }

  static create(): ReferenceDoc {
    return new ReferenceDoc();
  }

  static fromUpdate(update: Uint8Array): ReferenceDoc {
    const doc = new ReferenceDoc();
    doc.applyUpdate(update);
    return doc;
  }

  isInitialized(): boolean {
    return this.metadata.has('id');
  }

  initialize(input: CreateReferenceInput & { id: string }): void {
    const now = Date.now();
    this.doc.transact(() => {
      this.metadata.set('id', input.id);
      this.metadata.set('sdId', input.sdId);
      this.metadata.set('citekey', input.citekey);
      this.metadata.set('title', input.title);
      this.metadata.set('authors', JSON.stringify(input.authors));
      this.metadata.set('year', input.year);
      this.metadata.set('abstract', input.abstract);
      this.metadata.set('journal', input.journal);
      this.metadata.set('doi', input.doi);
      this.metadata.set('url', input.url);
      this.metadata.set('type', input.type);
      this.metadata.set('tags', JSON.stringify(input.tags));
      this.metadata.set('sourceFile', input.sourceFile);
      this.metadata.set('created', now);
      this.metadata.set('modified', now);
      this.metadata.set('deleted', false);
    }, 'user');
  }

  update(fields: UpdateReferenceInput): void {
    this.doc.transact(() => {
      if (fields.citekey !== undefined) this.metadata.set('citekey', fields.citekey);
      if (fields.title !== undefined) this.metadata.set('title', fields.title);
      if (fields.authors !== undefined)
        this.metadata.set('authors', JSON.stringify(fields.authors));
      if (fields.year !== undefined) this.metadata.set('year', fields.year);
      if (fields.abstract !== undefined) this.metadata.set('abstract', fields.abstract);
      if (fields.journal !== undefined) this.metadata.set('journal', fields.journal);
      if (fields.doi !== undefined) this.metadata.set('doi', fields.doi);
      if (fields.url !== undefined) this.metadata.set('url', fields.url);
      if (fields.type !== undefined) this.metadata.set('type', fields.type);
      if (fields.tags !== undefined) this.metadata.set('tags', JSON.stringify(fields.tags));
      if (fields.sourceFile !== undefined) this.metadata.set('sourceFile', fields.sourceFile);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  markDeleted(): void {
    this.doc.transact(() => {
      this.metadata.set('deleted', true);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  getRecord(): ReferenceRecord | null {
    if (!this.isInitialized()) {
      return null;
    }

    const authorsRaw = this.metadata.get('authors') as string | undefined;
    const tagsRaw = this.metadata.get('tags') as string | undefined;

    return {
      id: this.metadata.get('id') as string,
      sdId: this.metadata.get('sdId') as string,
      citekey: this.metadata.get('citekey') as string,
      title: this.metadata.get('title') as string,
      authors: authorsRaw ? (JSON.parse(authorsRaw) as string[]) : [],
      year: (this.metadata.get('year') as number | null) ?? null,
      abstract: (this.metadata.get('abstract') as string) ?? '',
      journal: (this.metadata.get('journal') as string) ?? '',
      doi: (this.metadata.get('doi') as string) ?? '',
      url: (this.metadata.get('url') as string) ?? '',
      type: (this.metadata.get('type') as ReferenceType) ?? 'misc',
      tags: tagsRaw ? (JSON.parse(tagsRaw) as string[]) : [],
      sourceFile: (this.metadata.get('sourceFile') as string) ?? '',
      created: this.metadata.get('created') as number,
      modified: this.metadata.get('modified') as number,
      deleted: (this.metadata.get('deleted') as boolean) ?? false,
    };
  }

  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  applyUpdate(update: Uint8Array, origin: UpdateOrigin = 'remote'): void {
    Y.applyUpdate(this.doc, update, origin);
  }

  destroy(): void {
    this.doc.destroy();
  }
}
