/**
 * Shared BibTeX / DOI types for preload + renderer.
 *
 * Kept separate from main-process code so the preload bundle
 * does not accidentally include Node.js-only dependencies.
 */

import type { ReferenceType } from '@notecove/shared';

export interface CrossRefResult {
  doi: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  abstract: string;
  url: string;
  type: ReferenceType;
  /** Suggested citekey: lowercased first-author-family + year, e.g. "smith2024" */
  suggestedCitekey: string;
}
