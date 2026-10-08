/**
 * Sync Manifest Writer (Desktop)
 *
 * Generates a SyncDiagnosticManifest for a given Storage Directory by reading
 * all known entities from the desktop database. Writes the manifest to
 * {sdPath}/diagnostics/desktop.{timestamp}.manifest.json.
 */

import { promises as fs } from 'fs';
import { getSdFileSystem } from './storage/sd-file-system';
import { join } from 'path';
/** Sync diagnostic manifest format (version 2). */
interface SyncDiagnosticManifest {
  version: 2;
  platform: 'desktop' | 'ios';
  generatedAt: number;
  sdId: string;
  notes: string[];
  tasks: { id: string; stateId: string; projectId: string }[];
  folders: string[];
  projects: string[];
  virtualFolders: string[];
  attachments: Record<string, string[]>;
}

/** Minimal database surface needed by writeSyncManifest. */
interface ManifestDb {
  getNotesBySd(sdId: string): Promise<{ id: string }[]>;
  getFoldersBySd(sdId: string): Promise<{ id: string }[]>;
  getTaskRepository(): {
    listTasks(filter: {
      sdId: string;
    }): Promise<{ id: string; stateId: string; projectId: string }[]>;
  };
  getProjectRepository(): {
    listProjects(sdId: string, includeDeleted?: boolean): Promise<{ id: string }[]>;
  };
  getSmartFolderRepository(): { getSmartFoldersBySd(sdId: string): Promise<{ id: string }[]> };
}

/**
 * Generate and write a sync diagnostic manifest for one SD.
 *
 * @param database  Desktop database instance
 * @param sdId      Storage Directory ID to scope the query
 * @param sdPath    Filesystem path to the SD root
 * @returns         Absolute path to the written manifest file
 */
/**
 * Enumerate attachments from the SD filesystem.
 * Mirrors the iOS SyncManifestWriter: walks notes/{a}/{b}/{noteId}/attachments/
 * Returns a map of noteId -> [attachmentId, ...].
 */
async function enumerateAttachments(sdPath: string): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  const notesDir = join(sdPath, 'notes');

  let shardA: string[];
  try {
    shardA = await fs.readdir(notesDir);
  } catch {
    return result;
  }

  for (const a of shardA) {
    const aDir = join(notesDir, a);
    let shardB: string[];
    try {
      shardB = await fs.readdir(aDir);
    } catch {
      continue;
    }

    for (const b of shardB) {
      const bDir = join(aDir, b);
      let itemIds: string[];
      try {
        itemIds = await fs.readdir(bDir);
      } catch {
        continue;
      }

      for (const noteId of itemIds) {
        const attachmentsDir = join(bDir, noteId, 'attachments');
        let attIds: string[];
        try {
          attIds = await fs.readdir(attachmentsDir);
        } catch {
          continue;
        }
        if (attIds.length > 0) {
          result[noteId] = attIds;
        }
      }
    }
  }

  return result;
}

export async function writeSyncManifest(
  database: ManifestDb,
  sdId: string,
  sdPath: string
): Promise<string> {
  const taskRepo = database.getTaskRepository();
  const projectRepo = database.getProjectRepository();
  const smartFolderRepo = database.getSmartFolderRepository();

  // Fetch all entities for this SD in parallel
  const [notes, tasks, folders, projects, virtualFolders, attachmentMap] = await Promise.all([
    database.getNotesBySd(sdId),
    taskRepo.listTasks({ sdId }),
    database.getFoldersBySd(sdId),
    projectRepo.listProjects(sdId),
    smartFolderRepo.getSmartFoldersBySd(sdId),
    enumerateAttachments(sdPath),
  ]);

  const manifest: SyncDiagnosticManifest = {
    version: 2,
    platform: 'desktop',
    generatedAt: Date.now(),
    sdId,
    notes: notes.map((n) => n.id).sort(),
    tasks: tasks
      .map((t) => ({ id: t.id, stateId: t.stateId, projectId: t.projectId }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    folders: folders.map((f) => f.id).sort(),
    projects: projects.map((p) => p.id).sort(),
    virtualFolders: virtualFolders.map((vf) => vf.id).sort(),
    attachments: attachmentMap,
  };

  // Ensure the diagnostics directory exists
  const diagnosticsDir = join(sdPath, 'diagnostics');
  const sdFs = getSdFileSystem();
  await sdFs.mkdir(diagnosticsDir);

  const filename = `desktop.${manifest.generatedAt}.manifest.json`;
  const filePath = join(diagnosticsDir, filename);
  await sdFs.writeFile(filePath, new TextEncoder().encode(JSON.stringify(manifest, null, 2)));

  return filePath;
}
