/**
 * Reference Type Definitions for Renderer
 *
 * Bibliographic reference data types used by the reference IPC API.
 */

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

export type ReferenceTypeValue =
  | 'article'
  | 'book'
  | 'inproceedings'
  | 'misc'
  | 'phdthesis'
  | 'techreport';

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
