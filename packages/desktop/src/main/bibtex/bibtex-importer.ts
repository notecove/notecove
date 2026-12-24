/**
 * BibTeX Importer
 *
 * Imports parsed BibTeX entries into NoteCove reference CRDTs.
 * Handles create (new citekey) and update (changed fields) cases.
 * Existing references with no field changes are left untouched.
 */

import { randomUUID } from 'crypto';
import { parseBibTeX, type ParsedReference } from './bibtex-parser';
import type { ReferenceDoc, UpdateReferenceInput } from '@notecove/shared';

export interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
}

interface ReferenceRepoLike {
  getReferenceByCitekey: (sdId: string, citekey: string) => Promise<{ id: string } | null>;
}

interface CRDTManagerLike {
  loadReferenceDoc: (sdId: string, referenceId: string) => Promise<ReferenceDoc>;
}

/**
 * Build the set of changed fields by comparing parsed entry with current doc record.
 * Returns null if no fields changed (skip update).
 */
function buildUpdateInput(doc: ReferenceDoc, entry: ParsedReference): UpdateReferenceInput | null {
  const record = doc.getRecord();
  if (!record) return null;

  const updates: UpdateReferenceInput = {};
  let hasChanges = false;

  const authorsJson = JSON.stringify(entry.authors);
  const currentAuthorsJson = JSON.stringify(record.authors);

  if (record.title !== entry.title) {
    updates.title = entry.title;
    hasChanges = true;
  }
  if (currentAuthorsJson !== authorsJson) {
    updates.authors = entry.authors;
    hasChanges = true;
  }
  if (record.year !== (entry.year ?? null)) {
    updates.year = entry.year ?? null;
    hasChanges = true;
  }
  if (record.abstract !== (entry.abstract ?? '')) {
    updates.abstract = entry.abstract ?? '';
    hasChanges = true;
  }
  if (record.journal !== (entry.journal ?? '')) {
    updates.journal = entry.journal ?? '';
    hasChanges = true;
  }
  if (record.doi !== (entry.doi ?? '')) {
    updates.doi = entry.doi ?? '';
    hasChanges = true;
  }
  if (record.url !== (entry.url ?? '')) {
    updates.url = entry.url ?? '';
    hasChanges = true;
  }
  if (record.type !== entry.type) {
    updates.type = entry.type;
    hasChanges = true;
  }
  if (record.citekey !== entry.citekey) {
    updates.citekey = entry.citekey;
    hasChanges = true;
  }

  return hasChanges ? updates : null;
}

/**
 * Import BibTeX entries from a bib file string into the CRDT layer.
 *
 * For each entry:
 * - If the citekey exists in this SD: load the doc, check for changes, update if needed
 * - If new: create a new ReferenceDoc with a fresh UUID
 *
 * Does NOT delete references that have been removed from the .bib file.
 * That's a user action, not an automatic one.
 */
export async function importBibEntries(
  sdId: string,
  bibContent: string,
  crdtManager: CRDTManagerLike,
  referenceRepo: ReferenceRepoLike
): Promise<ImportResult> {
  const rawEntries = parseBibTeX(bibContent);

  // Deduplicate by citekey — last occurrence wins (matches typical .bib editor behavior)
  const seen = new Map<string, ParsedReference>();
  for (const entry of rawEntries) {
    seen.set(entry.citekey, entry);
  }
  const entries = [...seen.values()];

  const result: ImportResult = { created: 0, updated: 0, unchanged: 0 };

  for (const entry of entries) {
    const existing = await referenceRepo.getReferenceByCitekey(sdId, entry.citekey);

    if (existing) {
      // Update path: load the doc, check for changes
      const doc = await crdtManager.loadReferenceDoc(sdId, existing.id);
      const updates = buildUpdateInput(doc, entry);
      if (updates) {
        doc.update(updates);
        result.updated++;
      } else {
        result.unchanged++;
      }
    } else {
      // Create path: new reference with a fresh UUID
      const newId = randomUUID();
      const doc = await crdtManager.loadReferenceDoc(sdId, newId);
      doc.initialize({
        id: newId,
        sdId,
        citekey: entry.citekey,
        title: entry.title ?? '',
        authors: entry.authors,
        year: entry.year ?? null,
        abstract: entry.abstract ?? '',
        journal: entry.journal ?? '',
        doi: entry.doi ?? '',
        url: entry.url ?? '',
        type: entry.type,
        tags: [],
        sourceFile: '',
      });
      result.created++;
    }
  }

  return result;
}
