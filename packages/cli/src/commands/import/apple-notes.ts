/**
 * `notecove import apple-notes` — imports notes from Apple Notes into Notecove.
 *
 * Preserves Apple Notes folder structure as Notecove subfolders under a parent
 * "Apple Notes" folder (or whatever --folder specifies).
 *
 * Two-pass strategy:
 * 1. Pass 1: For each note, convert HTML → Markdown, create in the matching subfolder.
 *    Internal `applenote://link/UUID` links are kept as external markdown links.
 *    A `title → notecoveId` map is built for link resolution.
 * 2. Pass 2: For notes that contained `applenote://` links, replace those links
 *    with `[[N:notecoveId|Title]]` (resolved by title lookup in the map).
 *
 * --retroactive mode: re-processes notes that were already imported (using a manifest)
 * to fix missing hashtags, garbled tables, and unresolved links.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { readFile, writeFile } from 'fs/promises';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { convertAppleNotesHtml } from './apple-notes-html.js';
import { readAllNotesViaAppleScript, type InlineAttachment } from './apple-notes-reader.js';
import type { NoteCache } from '@notecove/shared';

interface ImportOptions {
  folder?: string;
  sd?: string;
  dryRun?: boolean;
  manifestOut?: string;
  retroactive?: string;
  verbose?: boolean;
}

/** Manifest format written by --manifest-out and read by --retroactive */
interface ImportManifest {
  [folderName: string]: {
    id: string; // Notecove folder ID
    notes: Record<string, { title: string; ncId: string }>; // appleId → { title, ncId }
  };
}

type ApiClient = Awaited<ReturnType<typeof getClient>>;

export function createAppleNotesCommand(): Command {
  return new Command('apple-notes')
    .description('Import notes from Apple Notes into Notecove, preserving folder structure')
    .option(
      '--folder <name>',
      'Parent folder name in Notecove to import into (default: "Apple Notes")'
    )
    .option('--sd <id>', 'Target storage directory ID')
    .option('--dry-run', 'Print what would happen without making changes')
    .option('--manifest-out <path>', 'Write folder/note ID map to a JSON file after import')
    .option(
      '--retroactive <manifest>',
      'Re-process already-imported notes using an existing manifest to fix tags, links, and tables'
    )
    .option('--verbose', 'Verbose output')
    .action(async (options: ImportOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        if (options.retroactive) {
          await runRetroactiveMode(client, options);
        } else {
          await runImportMode(client, options);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Import failed:'), message);
        process.exit(1);
      }
    });
}

async function runImportMode(client: ApiClient, options: ImportOptions): Promise<void> {
  const verbose = options.verbose ?? false;
  const dryRun = options.dryRun ?? false;
  const parentFolderName = options.folder ?? 'Apple Notes';

  console.log(chalk.bold('Reading notes from Apple Notes...'));
  const notes = await readAllNotesViaAppleScript();
  console.log(chalk.dim(`Found ${notes.length} notes`));

  // Collect unique folder names
  const uniqueFolders = [...new Set(notes.map((n) => n.folder))].sort();

  if (dryRun) {
    console.log(
      chalk.dim(
        `\nWould create parent folder: "${parentFolderName}" with ${uniqueFolders.length} subfolders:`
      )
    );
    for (const f of uniqueFolders) {
      const count = notes.filter((n) => n.folder === f).length;
      console.log(chalk.dim(`  ${f}/ (${count} notes)`));
    }
    console.log();
  }

  // Ensure parent folder + one subfolder per Apple Notes folder
  const folderIdMap = new Map<string, string>(); // appleFolder → notecoveFolderId
  let parentFolderId: string | null = null;

  if (!dryRun) {
    parentFolderId = await ensureFolder(client, parentFolderName, null, options.sd);
    if (!parentFolderId) {
      console.error(chalk.red(`Failed to create/find parent folder "${parentFolderName}"`));
      process.exit(1);
    }

    for (const folderName of uniqueFolders) {
      const folderId = await ensureFolder(client, folderName, parentFolderId, options.sd);
      if (folderId) {
        folderIdMap.set(folderName, folderId);
      } else {
        console.error(
          chalk.yellow(`  ⚠ Could not create subfolder "${folderName}", notes will go to parent`)
        );
        folderIdMap.set(folderName, parentFolderId);
      }
    }
  }

  // Pass 1: Create all notes, build title→notecoveId map
  // Track duplicate titles so link resolution can warn (applenote:// links use title, not Core Data ID)
  const titleToId = new Map<string, string>();
  const duplicateTitles = new Set<string>();
  const notesWithAppleLinks: Array<{
    notecoveId: string;
    appleLinks: Array<{ uuid: string; title: string }>;
  }> = [];
  // Track per-folder manifest entries
  const manifestFolders: ImportManifest = {};

  let created = 0;
  let failed = 0;

  for (const note of notes) {
    const { markdown, appleLinks } = convertAppleNotesHtml(
      note.htmlBody,
      note.title,
      note.inlineAttachments
    );
    const folderId = folderIdMap.get(note.folder) ?? parentFolderId;

    if (dryRun) {
      console.log(`[dry-run] Would create: "${note.title}" in ${parentFolderName}/${note.folder}`);
      if (appleLinks.length > 0) {
        console.log(`  apple links: ${appleLinks.map((l) => l.title).join(', ')}`);
      }
      continue;
    }

    if (verbose) {
      process.stdout.write(chalk.dim(`  Creating: ${note.folder}/${note.title}...`));
    }

    try {
      const createdNote = (await client.createNote({
        folderId,
        sdId: options.sd,
        content: `# ${note.title}\n\n${markdown}`,
        contentFormat: 'markdown',
      })) as NoteCache;

      const lowerTitle = note.title.toLowerCase();
      if (titleToId.has(lowerTitle)) {
        duplicateTitles.add(lowerTitle);
      }
      titleToId.set(lowerTitle, createdNote.id);

      // Track for manifest (keyed by Apple Core Data ID to handle duplicate titles)
      if (!manifestFolders[note.folder]) {
        manifestFolders[note.folder] = { id: folderId ?? '', notes: {} };
      }
      manifestFolders[note.folder].notes[note.id] = { title: note.title, ncId: createdNote.id };

      if (appleLinks.length > 0) {
        notesWithAppleLinks.push({ notecoveId: createdNote.id, appleLinks });
      }

      if (verbose) process.stdout.write(chalk.green(' ✓\n'));
      created++;
    } catch (err) {
      if (verbose) process.stdout.write(chalk.red(' ✗\n'));
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.yellow(`  ⚠ Failed to create "${note.title}": ${msg}`));
      failed++;
    }
  }

  // Pass 2: Resolve applenote:// links for notes that had them
  if (!dryRun && notesWithAppleLinks.length > 0) {
    console.log(chalk.dim(`\nResolving internal links in ${notesWithAppleLinks.length} notes...`));
    let resolved = 0;

    for (const { notecoveId, appleLinks } of notesWithAppleLinks) {
      if (verbose) {
        const unresolvable = appleLinks.filter((l) => !titleToId.has(l.title.toLowerCase()));
        if (unresolvable.length > 0) {
          console.log(
            chalk.yellow(
              `  Could not resolve: ${unresolvable.map((l) => `"${l.title}"`).join(', ')}`
            )
          );
        }
      }

      let updatedContent: string | undefined;
      try {
        const shown = (await client.getNote(notecoveId, 'markdown')) as { content?: string };
        updatedContent = shown.content;
      } catch {
        continue;
      }
      if (!updatedContent) continue;

      let changed = false;
      let newContent = updatedContent;
      for (const link of appleLinks) {
        const lowerLinkTitle = link.title.toLowerCase();
        const linkedId = titleToId.get(lowerLinkTitle);
        if (!linkedId) continue;
        if (duplicateTitles.has(lowerLinkTitle)) {
          console.log(
            chalk.yellow(
              `  ⚠ Ambiguous link to "${link.title}" — multiple notes share this title; linking to most recently imported`
            )
          );
        }
        const pattern = `[${link.title}](applenote://link/${link.uuid})`;
        if (newContent.includes(pattern)) {
          newContent = newContent.split(pattern).join(`[[N:${linkedId}|${link.title}]]`);
          changed = true;
        }
      }

      if (changed) {
        try {
          await client.updateNote(notecoveId, { content: newContent, contentFormat: 'markdown' });
          resolved++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(chalk.yellow(`  ⚠ Failed to resolve links in ${notecoveId}: ${msg}`));
        }
      }
    }

    if (resolved > 0) {
      console.log(chalk.green(`✓ Resolved internal links in ${resolved} notes`));
    }
  }

  // Write manifest if requested
  if (!dryRun && options.manifestOut) {
    await writeFile(options.manifestOut, JSON.stringify(manifestFolders, null, 2), 'utf-8');
    console.log(chalk.dim(`Manifest written to ${options.manifestOut}`));
  }

  if (!dryRun) {
    console.log(chalk.green(`\n✓ Import complete: ${created} created, ${failed} failed`));
  } else {
    console.log(
      chalk.dim(
        `\n[dry-run] Would create ${notes.length} notes across ${uniqueFolders.length} folders`
      )
    );
  }
}

async function runRetroactiveMode(client: ApiClient, options: ImportOptions): Promise<void> {
  const verbose = options.verbose ?? false;
  const dryRun = options.dryRun ?? false;

  console.log(chalk.bold('Running retroactive fix...'));
  console.log(chalk.dim(`Reading manifest: ${options.retroactive}`));

  const manifestText = await readFile(options.retroactive!, 'utf-8');
  const manifest = JSON.parse(manifestText) as ImportManifest;

  console.log(chalk.dim('Reading notes from Apple Notes...'));
  const appleNotes = await readAllNotesViaAppleScript();

  // Build appleId→note map from Apple Notes (includes inlineAttachments from DB)
  const appleIdToNote = new Map<
    string,
    { htmlBody: string; title: string; inlineAttachments: InlineAttachment[] }
  >();
  for (const note of appleNotes) {
    appleIdToNote.set(note.id, {
      htmlBody: note.htmlBody,
      title: note.title,
      inlineAttachments: note.inlineAttachments,
    });
  }

  // Build title→notecoveId map from manifest (for applenote:// link resolution; best-effort)
  const titleToNotecoveId = new Map<string, string>();
  const manifestDuplicateTitles = new Set<string>();
  for (const folder of Object.values(manifest)) {
    for (const entry of Object.values(folder.notes)) {
      const lowerTitle = entry.title.toLowerCase();
      if (titleToNotecoveId.has(lowerTitle)) {
        manifestDuplicateTitles.add(lowerTitle);
      }
      titleToNotecoveId.set(lowerTitle, entry.ncId);
    }
  }

  let updated = 0;
  let skipped = 0;
  let notFound = 0;

  for (const [folderName, folder] of Object.entries(manifest)) {
    for (const [appleId, { title, ncId: notecoveId }] of Object.entries(folder.notes)) {
      const appleNote = appleIdToNote.get(appleId);
      if (!appleNote) {
        if (verbose) {
          console.log(chalk.yellow(`  ⚠ Not in Apple Notes: "${title}" (${folderName})`));
        }
        notFound++;
        continue;
      }

      const { markdown, appleLinks } = convertAppleNotesHtml(
        appleNote.htmlBody,
        title,
        appleNote.inlineAttachments
      );

      // Resolve applenote:// links by title lookup (best-effort; warns on duplicates)
      let finalMarkdown = markdown;
      for (const link of appleLinks) {
        const lowerLinkTitle = link.title.toLowerCase();
        const linkedId = titleToNotecoveId.get(lowerLinkTitle);
        if (!linkedId) {
          if (verbose) {
            console.log(chalk.yellow(`  ⚠ Could not resolve link to "${link.title}"`));
          }
          continue;
        }
        if (manifestDuplicateTitles.has(lowerLinkTitle)) {
          console.log(
            chalk.yellow(
              `  ⚠ Ambiguous link to "${link.title}" — multiple notes share this title; linking to most recently seen`
            )
          );
        }
        const pattern = `[${link.title}](applenote://link/${link.uuid})`;
        finalMarkdown = finalMarkdown.split(pattern).join(`[[N:${linkedId}|${link.title}]]`);
      }

      const fullContent = `# ${title}\n\n${finalMarkdown}`;

      if (dryRun) {
        console.log(`[dry-run] Would update: "${title}" (${notecoveId})`);
        skipped++;
        continue;
      }

      try {
        await client.updateNote(notecoveId, { content: fullContent, contentFormat: 'markdown' });
        if (verbose) {
          console.log(chalk.green(`  ✓ Updated: "${title}"`));
        }
        updated++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.yellow(`  ⚠ Failed to update "${title}" (${notecoveId}): ${msg}`));
        skipped++;
      }
    }
  }

  console.log(
    chalk.green(
      `\n✓ Retroactive fix complete: ${updated} updated, ${skipped} skipped, ${notFound} not found in Apple Notes`
    )
  );
}

/**
 * Find an existing folder by name (optionally scoped to a parent) or create it.
 */
async function ensureFolder(
  client: ApiClient,
  name: string,
  parentId: string | null,
  sdId?: string
): Promise<string | null> {
  try {
    const result = await client.listFolders();
    const allFolders = result.folders.flatMap((sd) => sd.folders);

    // Match by name AND parent
    const existing = allFolders.find(
      (f) => f.name === name && (parentId === null ? f.parentId === null : f.parentId === parentId)
    );
    if (existing) return existing.id;

    // Resolve SD: use provided sdId, or the SD that owns the parent, or the first SD
    let resolvedSdId = sdId;
    if (!resolvedSdId && parentId) {
      const parentFolder = allFolders.find((f) => f.id === parentId);
      resolvedSdId = parentFolder?.sdId;
    }
    if (!resolvedSdId) {
      resolvedSdId = result.folders[0]?.sdId;
    }
    if (!resolvedSdId) return null;

    const created = await client.createFolder({ name, parentId, sdId: resolvedSdId });
    return created.folder.id;
  } catch {
    return null;
  }
}

export const appleNotesCommand = createAppleNotesCommand();
