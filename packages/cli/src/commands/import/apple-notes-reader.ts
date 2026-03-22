/**
 * Apple Notes reader — exports all notes via AppleScript.
 *
 * Uses AppleScript batch property access (`name of every note of folder`,
 * `body of every note of folder`) for fast extraction, then writes to a
 * temp file using AppleScript's native file I/O to avoid the `quoted form of`
 * size limit on large note sets.
 *
 * Also reads inline link attachments from the Apple Notes Core Data SQLite
 * database (NoteStore.sqlite), since the AppleScript `body` property strips
 * internal applenote://link/ URLs. These are re-injected as markdown links
 * during import.
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import { mkdtemp, readFile, rm, access } from 'fs/promises';
import { tmpdir, homedir } from 'os';
import { join } from 'path';

const execFileAsync = promisify(execFile);

/**
 * An inline attachment from the Apple Notes Core Data database.
 *
 * The AppleScript `body` property replaces every inline attachment (hashtag or
 * link) with a bare `<br>` element. The database provides the real content so
 * that the converter can substitute the `<br>` placeholders in order.
 */
export type InlineAttachment =
  | { type: 'link'; displayText: string; targetUuid: string }
  | { type: 'hashtag'; tagText: string };

export interface ParsedNote {
  account: string;
  folder: string;
  title: string;
  id: string;
  htmlBody: string;
  /**
   * Inline attachments (links + hashtags) in the order they appear in the note,
   * read from the Apple Notes Core Data database. Empty if DB unavailable.
   */
  inlineAttachments: InlineAttachment[];
}

/** Path to the Apple Notes Core Data SQLite database. */
const NOTES_DB_PATH = join(
  homedir(),
  'Library/Group Containers/group.com.apple.notes/NoteStore.sqlite'
);

/**
 * Parse the Z_PK (Core Data local primary key) from an Apple Notes Core Data ID.
 * e.g. "x-coredata://STORE-UUID/ICNote/p404" → 404
 */
export function parseCoreDataPk(coreDataId: string): number | null {
  const match = /\/p(\d+)$/.exec(coreDataId);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Read inline attachments (links + hashtags) for a set of note PKs from the
 * Apple Notes Core Data SQLite database.
 *
 * Returns a map from note Z_PK → ordered array of InlineAttachment.
 * The order matches the text order (Apple Notes assigns Z_PK sequentially as
 * attachments are inserted). Returns an empty map if the DB is unavailable.
 */
async function readNoteAttachmentsFromDB(
  notePks: number[]
): Promise<Map<number, InlineAttachment[]>> {
  if (notePks.length === 0) return new Map();

  try {
    await access(NOTES_DB_PATH);
  } catch {
    return new Map();
  }

  const pkList = notePks.join(',');
  // Query both link and hashtag attachment types, ordered by Z_PK (text order).
  const query = [
    'SELECT ZNOTE1, ZTYPEUTI1, ZTOKENCONTENTIDENTIFIER, ZALTTEXT',
    'FROM ZICCLOUDSYNCINGOBJECT',
    'WHERE Z_ENT=9',
    `AND ZNOTE1 IN (${pkList})`,
    "AND ZTYPEUTI1 IN ('com.apple.notes.inlinetextattachment.link',",
    "'com.apple.notes.inlinetextattachment.hashtag')",
    'ORDER BY ZNOTE1, Z_PK',
  ].join(' ');

  try {
    const { stdout } = await execFileAsync('sqlite3', ['-json', NOTES_DB_PATH, query]);
    const rows = JSON.parse(stdout.trim() || '[]') as Array<{
      ZNOTE1: number;
      ZTYPEUTI1: string;
      ZTOKENCONTENTIDENTIFIER: string;
      ZALTTEXT: string | null;
    }>;

    const result = new Map<number, InlineAttachment[]>();
    for (const row of rows) {
      const list = result.get(row.ZNOTE1) ?? [];

      if (row.ZTYPEUTI1.endsWith('.link') && row.ZALTTEXT) {
        // ZTOKENCONTENTIDENTIFIER = "applenotes:note/{uuid}?ownerIdentifier=..."
        const uuidMatch = /^applenotes:note\/([^?]+)/.exec(row.ZTOKENCONTENTIDENTIFIER);
        if (uuidMatch) {
          list.push({
            type: 'link',
            displayText: row.ZALTTEXT,
            targetUuid: uuidMatch[1].toUpperCase(),
          });
        }
      } else if (row.ZTYPEUTI1.endsWith('.hashtag')) {
        // ZTOKENCONTENTIDENTIFIER = hashtag text in uppercase, e.g. "PARIS-2025-10-04"
        const tagText = row.ZTOKENCONTENTIDENTIFIER.toLowerCase();
        list.push({ type: 'hashtag', tagText });
      }

      result.set(row.ZNOTE1, list);
    }
    return result;
  } catch {
    return new Map();
  }
}

const BODY_START = '===NC_BODY===';

/**
 * Parse the raw text exported by the AppleScript into structured notes.
 * Exported purely so it can be unit-tested without running AppleScript.
 */
export function parseExportedNotes(text: string): ParsedNote[] {
  if (!text || !text.trim()) return [];

  const notes: ParsedNote[] = [];

  // Split on lines that are EXACTLY NOTE_START (multiline match).
  // This avoids false splits when the separator text appears inside a note body.
  const blocks = text.split(/^===NC_NOTE===$/m);

  for (const block of blocks) {
    if (!block.trim()) continue;

    // Find where the body starts (exact-line match for body start)
    const bodyStartMatch = block.match(/^===NC_BODY===$/m);
    if (!bodyStartMatch || bodyStartMatch.index === undefined) continue;

    const bodyStartIdx = bodyStartMatch.index;
    const afterBodyStart = bodyStartIdx + BODY_START.length;

    // Find ===NC_END=== as an exact line after the body start
    const bodyEndMatch = block.substring(afterBodyStart).match(/^===NC_END===$/m);
    const bodyEndOffset =
      bodyEndMatch && bodyEndMatch.index !== undefined ? bodyEndMatch.index : -1;

    const headerSection = block.substring(0, bodyStartIdx);
    const bodySection =
      bodyEndOffset !== -1
        ? block.substring(afterBodyStart, afterBodyStart + bodyEndOffset)
        : block.substring(afterBodyStart);

    // Parse header fields
    const header: Record<string, string> = {};
    for (const line of headerSection.split('\n')) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const key = line.substring(0, colonIdx).trim();
      const value = line.substring(colonIdx + 1).trim();
      if (key) header[key] = value;
    }

    const account = header['ACCOUNT'] ?? '';
    const folder = header['FOLDER'] ?? '';
    const title = header['TITLE'] ?? '';
    const id = header['ID'] ?? '';

    // Trim a single leading newline from the body (added by the write command)
    const htmlBody = bodySection.startsWith('\n') ? bodySection.substring(1) : bodySection;

    // Trim trailing newline before ===NC_END===
    const trimmedBody = htmlBody.endsWith('\n') ? htmlBody.slice(0, -1) : htmlBody;

    notes.push({ account, folder, title, id, htmlBody: trimmedBody, inlineAttachments: [] });
  }

  return notes;
}

/**
 * Build the AppleScript that exports all notes to a temp file.
 */
function buildExportScript(outputPath: string): string {
  // Escape the path for AppleScript string literal
  const escapedPath = outputPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  return `
tell application "Notes"
  set outputPath to "${escapedPath}"
  set fileRef to open for access POSIX file outputPath with write permission
  set eof fileRef to 0

  repeat with acct in accounts
    set acctName to name of acct
    repeat with fld in folders of acct
      try
        set fldNotes to every note of fld
        set fldCount to count of fldNotes
        if fldCount > 0 then
          set fldName to name of fld
          set allTitles to name of every note of fld
          set allBodies to body of every note of fld

          repeat with i from 1 to fldCount
            set noteId to id of (item i of fldNotes)
            write "===NC_NOTE===" & linefeed to fileRef as «class utf8»
            write "ACCOUNT: " & acctName & linefeed to fileRef as «class utf8»
            write "FOLDER: " & fldName & linefeed to fileRef as «class utf8»
            write "TITLE: " & (item i of allTitles) & linefeed to fileRef as «class utf8»
            write "ID: " & noteId & linefeed to fileRef as «class utf8»
            write "===NC_BODY===" & linefeed to fileRef as «class utf8»
            write (item i of allBodies) to fileRef as «class utf8»
            write linefeed & "===NC_END===" & linefeed to fileRef as «class utf8»
          end repeat
        end if
      end try
    end repeat
  end repeat

  close access fileRef
  return "ok"
end tell
`;
}

/**
 * Read all notes from Apple Notes via AppleScript.
 * Requires Apple Notes to be accessible (macOS only).
 */
export async function readAllNotesViaAppleScript(): Promise<ParsedNote[]> {
  const tmpDir = await mkdtemp(join(tmpdir(), 'nc-apple-notes-'));
  const outputPath = join(tmpDir, 'export.txt');

  try {
    const script = buildExportScript(outputPath);
    await execFileAsync('osascript', ['-e', script]);
    const text = await readFile(outputPath, 'utf-8');
    const notes = parseExportedNotes(text);

    // Augment with inline attachments from the Core Data database.
    // The AppleScript body property replaces every inline attachment with <br>;
    // the DB provides the actual content so the converter can restore them.
    const pks = notes.map((n) => parseCoreDataPk(n.id)).filter((pk): pk is number => pk !== null);
    const attachmentsByPk = await readNoteAttachmentsFromDB(pks);

    return notes.map((note) => {
      const pk = parseCoreDataPk(note.id);
      return {
        ...note,
        inlineAttachments: (pk !== null ? attachmentsByPk.get(pk) : undefined) ?? [],
      };
    });
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}
