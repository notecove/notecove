/**
 * Generate changelogs.json from website changelog markdown files.
 *
 * Reads all *.md files from website/src/content/changelog/, parses their
 * YAML frontmatter (version, date, title), strips the frontmatter from
 * the content, and outputs a JSON file for the desktop app to bundle.
 *
 * Output: src/changelogs.json (sorted newest-first by semver)
 *
 * Usage: tsx scripts/generate-changelogs.ts
 */

import { promises as fs } from 'fs';
import * as path from 'path';

interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  content: string;
}

const CHANGELOG_DIR = path.resolve(__dirname, '../../../website/src/content/changelog');
const OUTPUT_FILE = path.resolve(__dirname, '../src/changelogs.json');

function parseFrontmatter(raw: string): { meta: Record<string, string>; content: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw.trim());
  if (!match) {
    return { meta: {}, content: raw };
  }

  const [, frontmatter, content] = match;
  const meta: Record<string, string> = {};

  for (const line of (frontmatter ?? '').split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const value = line
      .slice(colonIdx + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (key) meta[key] = value;
  }

  return { meta, content: (content ?? '').trim() };
}

function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] => v.split('.').map(Number);
  const [aMaj = 0, aMin = 0, aPatch = 0] = parse(a);
  const [bMaj = 0, bMin = 0, bPatch = 0] = parse(b);
  if (aMaj !== bMaj) return bMaj - aMaj; // descending
  if (aMin !== bMin) return bMin - aMin;
  return bPatch - aPatch;
}

async function generate(): Promise<void> {
  let files: string[];
  try {
    files = await fs.readdir(CHANGELOG_DIR);
  } catch {
    console.error(`[generate-changelogs] Cannot read changelog directory: ${CHANGELOG_DIR}`);
    process.exit(1);
  }

  const mdFiles = files.filter((f) => f.endsWith('.md'));

  const entries: ChangelogEntry[] = [];

  for (const file of mdFiles) {
    const filePath = path.join(CHANGELOG_DIR, file);
    const raw = await fs.readFile(filePath, 'utf-8');
    const { meta, content } = parseFrontmatter(raw);

    const version = meta['version'];
    const date = meta['date'] ?? '';
    const title = meta['title'] ?? version ?? file.replace('.md', '');

    if (!version) {
      console.warn(`[generate-changelogs] Skipping ${file}: no version in frontmatter`);
      continue;
    }

    entries.push({ version, date, title, content });
  }

  entries.sort((a, b) => compareVersions(a.version, b.version));

  await fs.writeFile(OUTPUT_FILE, JSON.stringify(entries, null, 2), 'utf-8');

  console.log(
    `[generate-changelogs] Wrote ${entries.length} entries to ${path.relative(process.cwd(), OUTPUT_FILE)}`
  );
}

generate().catch((err) => {
  console.error('[generate-changelogs] Fatal error:', err);
  process.exit(1);
});
