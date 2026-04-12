/**
 * BibTeX Watcher Service
 *
 * Manages per-SD file watching for .bib files.
 * - Starts a chokidar watcher for each SD that has a bibtex_path configured
 * - On file change: imports entries into the CRDT layer (bibtex-importer)
 * - On reference update: exports all SD references to the .bib file (bibtex-exporter)
 *
 * Guards against infinite loops: writes the .bib file with a "exporting" flag
 * so the file-change event is ignored while the export is in progress.
 */

import { readFileSync, writeFileSync } from 'fs';
import chokidar, { type FSWatcher } from 'chokidar';
import { importBibEntries } from './bibtex-importer';
import { referencesToBibTeX } from './bibtex-exporter';
import type { SqliteDatabase } from '../database/database';
import type { CRDTManager } from '../crdt/types';

interface WatcherEntry {
  sdId: string;
  bibPath: string;
  watcher: FSWatcher;
}

export class BibTeXWatcherService {
  private watchers = new Map<string, WatcherEntry>();
  /** sdId → true while we're writing the file so we skip reimport */
  private exporting = new Set<string>();
  /** sdId → debounce timer for export */
  private exportDebounce = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly database: SqliteDatabase,
    private readonly crdtManager: CRDTManager
  ) {}

  /** Start watching all SDs that have bibtex_path set */
  async startAll(): Promise<void> {
    const adapter = this.database.getAdapter();
    const rows = await adapter.all<{ id: string; bibtex_path: string }>(
      `SELECT id, bibtex_path FROM storage_dirs WHERE bibtex_path IS NOT NULL AND bibtex_path != ''`
    );
    for (const row of rows) {
      this.startWatcher(row.id, row.bibtex_path);
    }
  }

  /** Update the watcher for an SD (called when settings change) */
  updateWatcher(sdId: string, bibPath: string | null): void {
    this.stopWatcher(sdId);
    if (bibPath) {
      this.startWatcher(sdId, bibPath);
    }
  }

  /** Stop all watchers */
  stopAll(): void {
    const sdIds = [...this.watchers.keys()];
    for (const sdId of sdIds) {
      this.stopWatcher(sdId);
    }
  }

  /** Trigger an immediate import for an SD (called when user requests manual reload) */
  async triggerImport(sdId: string): Promise<void> {
    const entry = this.watchers.get(sdId);
    if (!entry) return;
    await this.doImport(sdId, entry.bibPath);
  }

  /** Trigger an export for an SD (called when references change) */
  triggerExport(sdId: string): void {
    const entry = this.watchers.get(sdId);
    if (!entry) return;

    // Debounce: wait 500ms after last change before writing
    const existing = this.exportDebounce.get(sdId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.exportDebounce.delete(sdId);
      void this.doExport(sdId, entry.bibPath);
    }, 500);
    this.exportDebounce.set(sdId, timer);
  }

  private startWatcher(sdId: string, bibPath: string): void {
    const watcher = chokidar.watch(bibPath, {
      persistent: false,
      ignoreInitial: false,
      awaitWriteFinish: { stabilityThreshold: 300, pollInterval: 100 },
    });

    watcher.on('change', () => {
      if (this.exporting.has(sdId)) return; // skip reimport during export
      void this.doImport(sdId, bibPath);
    });

    watcher.on('add', () => {
      if (this.exporting.has(sdId)) return;
      void this.doImport(sdId, bibPath);
    });

    this.watchers.set(sdId, { sdId, bibPath, watcher });
    console.log(`[BibTeXWatcher] Watching ${bibPath} for SD ${sdId}`);
  }

  private stopWatcher(sdId: string): void {
    const entry = this.watchers.get(sdId);
    if (entry) {
      void entry.watcher.close();
      this.watchers.delete(sdId);
    }
    const timer = this.exportDebounce.get(sdId);
    if (timer) {
      clearTimeout(timer);
      this.exportDebounce.delete(sdId);
    }
  }

  private async doImport(sdId: string, bibPath: string): Promise<void> {
    let content: string;
    try {
      content = readFileSync(bibPath, 'utf-8');
    } catch {
      console.log(`[BibTeXWatcher] Could not read ${bibPath}`);
      return;
    }

    try {
      const referenceRepo = this.database.getReferenceRepository();
      const repoLike = {
        getReferenceByCitekey: referenceRepo.getReferenceByCitekey.bind(referenceRepo),
      };
      const result = await importBibEntries(sdId, content, this.crdtManager, repoLike);
      console.log(
        `[BibTeXWatcher] Import complete for SD ${sdId}: ` +
          `${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged`
      );
    } catch (err) {
      console.error(`[BibTeXWatcher] Import error for SD ${sdId}:`, err);
    }
  }

  private async doExport(sdId: string, bibPath: string): Promise<void> {
    this.exporting.add(sdId);
    try {
      const referenceRepo = this.database.getReferenceRepository();
      const refs = await referenceRepo.getReferencesForSD(sdId, { includeDeleted: false });
      const bib = referencesToBibTeX(refs);
      writeFileSync(bibPath, bib, 'utf-8');
      console.log(`[BibTeXWatcher] Exported ${refs.length} references to ${bibPath}`);
    } catch (err) {
      console.error(`[BibTeXWatcher] Export error for SD ${sdId}:`, err);
    } finally {
      // Small delay before clearing flag so the write-finish event is still suppressed
      setTimeout(() => this.exporting.delete(sdId), 600);
    }
  }
}
