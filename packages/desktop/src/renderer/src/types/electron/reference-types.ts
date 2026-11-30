/**
 * Reference Type Definitions for Renderer
 *
 * Bibliographic reference data types used by the reference IPC API.
 */

import type { ReferenceType } from '@notecove/shared';

/** Reference SQLite cache data (used for list/get operations) */
export interface ReferenceCacheData {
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

// Alias for @notecove/shared's ReferenceType (packages/shared/src/crdt/reference-doc.ts),
// kept under this module's existing name — this and ReferenceType used to be two independently
// maintained copies of the same literal union.
export type ReferenceTypeValue = ReferenceType;

/** Input for creating a new reference */
export interface CreateReferenceCacheInput {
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
  type: ReferenceTypeValue;
  tags: string[];
  sourceFile: string;
}

/** Input for updating an existing reference */
export interface UpdateReferenceCacheInput {
  citekey?: string;
  title?: string;
  authors?: string[];
  year?: number | null;
  abstract?: string;
  journal?: string;
  doi?: string;
  url?: string;
  type?: ReferenceTypeValue;
  tags?: string[];
  sourceFile?: string;
}
