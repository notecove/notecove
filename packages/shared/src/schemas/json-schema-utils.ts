/**
 * JSON Schema generation for CLI --json-schema output.
 *
 * All response schemas in this directory are zod strict-object schemas
 * (z.strictObject / .strict()), so they double as the runtime contract for
 * CLI --json output: unrecognized keys throw instead of being silently
 * stripped, catching raw-object-spread regressions (see
 * ADR/integration/cli-json-output-conventions.md) at the point the bad
 * shape is produced, not years later when a consumer notices a drifted doc.
 */
import { z } from 'zod';

/** Generate a draft 2020-12 JSON Schema document for a zod schema. */
export function toJsonSchema(schema: z.ZodType): unknown {
  return z.toJSONSchema(schema);
}
