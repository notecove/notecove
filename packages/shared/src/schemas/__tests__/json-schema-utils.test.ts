import { z } from 'zod';
import { toJsonSchema } from '../json-schema-utils.js';

describe('toJsonSchema', () => {
  it('produces draft-2020-12 output for a strict object schema', () => {
    const schema = z.strictObject({ a: z.string(), b: z.number().optional() });
    const jsonSchema = toJsonSchema(schema) as Record<string, unknown>;

    expect(jsonSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(jsonSchema.additionalProperties).toBe(false);
    expect(jsonSchema.required).toEqual(['a']);
  });
});
