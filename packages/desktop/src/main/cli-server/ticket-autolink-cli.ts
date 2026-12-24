/**
 * gh#130 Phase 5: CLI / main-process scan-on-write.
 *
 * Wraps the shared, I/O-free `autolinkTicketSlugsInMarkdown` with the main-process
 * repositories it needs to resolve candidates: `ProjectRepository.listProjects()` for the
 * known slug-prefix set, and `TaskRepository.getTaskBySlug()` to resolve each candidate.
 * The CLI server runs in the same Electron main process as these repositories, so no IPC
 * round-trip is needed (unlike the renderer, which resolves via `task:resolveSlugPrefix`).
 *
 * Per the design decision for this phase: only candidates that resolve to exactly one task
 * are converted. Ambiguous matches are left as plain text — there is no UI here to show a
 * disambiguation picker.
 */

import { autolinkTicketSlugsInMarkdown } from '@notecove/shared';
import type { SqliteDatabase } from '../database';

/**
 * Scan raw markdown `content` for bare ticket-slug references and convert every
 * unique match to `[[T:id|title]]` syntax before it is parsed into ProseMirror content.
 * Returns `content` unchanged if there are no known projects or no candidates found.
 */
export async function scanAndLinkTicketSlugsForCli(
  content: string,
  db: SqliteDatabase
): Promise<string> {
  const projectRepo = db.getProjectRepository();
  const projects = await projectRepo.listProjects();
  if (projects.length === 0) {
    return content;
  }

  const knownProjectSlugPrefixes = new Set(
    projects.map((project) => project.slugPrefix.toLowerCase())
  );

  const taskRepo = db.getTaskRepository();
  return autolinkTicketSlugsInMarkdown(content, knownProjectSlugPrefixes, (prefix, partialId) =>
    taskRepo.getTaskBySlug(prefix, partialId)
  );
}
