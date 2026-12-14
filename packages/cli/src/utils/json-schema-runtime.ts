/**
 * Runtime enforcement for CLI --json output: parse real response data through
 * its zod schema before printing, so a response shape can never silently
 * drift from its documented/generated JSON Schema (see
 * ADR/integration/cli-json-output-conventions.md). All schemas used here are
 * strict (z.strictObject / .strict()), so an unrecognized key throws instead
 * of being silently stripped.
 */
import { z } from 'zod';
import { toJsonSchema } from '@notecove/shared/schemas';

/** Validate `data` against `schema` and print it as formatted JSON. Throws on mismatch. */
export function printJson<T extends z.ZodType>(schema: T, data: unknown): void {
  const parsed = schema.parse(data);
  console.log(JSON.stringify(parsed, null, 2));
}

/**
 * Validate `data` against `schema` and print it as one compact (non-pretty)
 * JSON line — for NDJSON output, where each stdout line is a separate JSON
 * value validated independently, rather than one pretty-printed document.
 */
export function printJsonLine<T extends z.ZodType>(schema: T, data: unknown): void {
  const parsed = schema.parse(data);
  console.log(JSON.stringify(parsed));
}

/** Print `schema` itself as a draft 2020-12 JSON Schema document. */
export function printJsonSchema(schema: z.ZodType): void {
  console.log(JSON.stringify(toJsonSchema(schema), null, 2));
}
