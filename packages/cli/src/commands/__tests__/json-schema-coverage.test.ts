/**
 * Final full-surface regression for gh#123: every CLI command file that
 * declares `--json` must also wire `--json-schema` (via jsonSchemaOption) to
 * a real schema from @notecove/shared/schemas, and must validate its real
 * --json output through that same schema at runtime (printJson/
 * printJsonLine) instead of a bare JSON.stringify. This is the exact
 * invariant that slipped in Phase 12 (migrate-sd-mismatches, context
 * snapshot, task inbound-links had schemas but were never wired) and in
 * sd list (not wired at all) -- this test makes that class of gap
 * impossible to reintroduce silently.
 *
 * Per-command content tests (exact shape, real fixture data round-tripped
 * through the schema) live in each command's own __tests__ file; this test
 * only verifies the cross-cutting wiring and that every referenced schema
 * compiles to valid, non-empty JSON Schema.
 */
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import * as schemas from '@notecove/shared/schemas';
import { toJsonSchema } from '@notecove/shared/schemas';

const COMMANDS_DIR = path.join(__dirname, '..');

function listCommandFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listCommandFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

const SCHEMA_IDENTIFIER = /\b([A-Z][A-Za-z0-9]*Schema)\b/g;

const allFiles = listCommandFiles(COMMANDS_DIR);
const jsonFiles = allFiles.filter((f) => fs.readFileSync(f, 'utf8').includes("'--json'"));

describe('CLI --json-schema full-surface coverage (gh#123 Phase 13)', () => {
  it('covers exactly the 70 commands this feature targeted', () => {
    // Not an arbitrary number: this is gh#123's full inventoried --json
    // surface (see Explore note ccz2bv0j3g0x4shzdbtwdwpwxh), plus 7 more
    // added for gh#131 Phase 2 (channel create/list/show/post/messages/
    // reply/react), plus 5 more added for gh#131 Phase 2 (channel delete/
    // restore/purge/edit-message/delete-message), plus 1 more added for
    // gh#131 Phase 2 (channel/history.ts: list/diff/tag list). A file added
    // or removed here is real signal, not noise -- update deliberately, and
    // make sure the new/changed file is wired per the tests below.
    expect(jsonFiles.length).toBe(70);
  });

  describe.each(jsonFiles.map((f) => [path.relative(COMMANDS_DIR, f), f] as const))(
    '%s',
    (_rel, file) => {
      const source = fs.readFileSync(file, 'utf8');

      it('wires --json-schema via jsonSchemaOption', () => {
        expect(source).toMatch(/jsonSchemaOption/);
      });

      it('calls printJsonSchema with a real, non-empty schema from @notecove/shared/schemas', () => {
        const calls = [...source.matchAll(/printJsonSchema\(([^)]+)\)/g)];
        expect(calls.length).toBeGreaterThan(0);

        const schemaNames = new Set<string>();
        for (const call of calls) {
          for (const m of call[1].matchAll(SCHEMA_IDENTIFIER)) {
            schemaNames.add(m[1]);
          }
        }
        expect(schemaNames.size).toBeGreaterThan(0);

        for (const name of schemaNames) {
          const schema = (schemas as unknown as Record<string, unknown>)[name];
          expect(schema).toBeInstanceOf(z.ZodType);
          const jsonSchema = toJsonSchema(schema as z.ZodType) as Record<string, unknown>;
          expect(jsonSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
          expect(Object.keys(jsonSchema).length).toBeGreaterThan(1);
        }
      });

      it('validates its real --json output at runtime via printJson or printJsonLine', () => {
        expect(source).toMatch(/\bprintJson(Line)?\(/);
      });
    }
  );
});
