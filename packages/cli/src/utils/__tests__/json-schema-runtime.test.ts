import { z } from 'zod';
import { printJson, printJsonLine, printJsonSchema } from '../json-schema-runtime';

describe('printJson', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  const schema = z.strictObject({ id: z.string(), name: z.string() });

  it('prints valid data as formatted JSON', () => {
    printJson(schema, { id: '1', name: 'ok' });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ id: '1', name: 'ok' }, null, 2));
  });

  it('throws a clear error when data is missing a required field', () => {
    expect(() => printJson(schema, { id: '1' })).toThrow();
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  it('throws a clear error when data has an extra undeclared key instead of silently stripping it', () => {
    expect(() => printJson(schema, { id: '1', name: 'ok', secretColumn: 'leak' })).toThrow();
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  it('supports arrays of the schema element type', () => {
    const arraySchema = z.array(schema);
    printJson(arraySchema, [
      { id: '1', name: 'a' },
      { id: '2', name: 'b' },
    ]);

    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify(
        [
          { id: '1', name: 'a' },
          { id: '2', name: 'b' },
        ],
        null,
        2
      )
    );
  });
});

describe('printJsonLine', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  const schema = z.strictObject({ id: z.string(), name: z.string() });

  it('prints valid data as a single compact JSON line, not pretty-printed', () => {
    printJsonLine(schema, { id: '1', name: 'ok' });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ id: '1', name: 'ok' }));
  });

  it('validates each call independently: one bad line throws without affecting a prior good line', () => {
    printJsonLine(schema, { id: '1', name: 'ok' });
    expect(() => printJsonLine(schema, { id: '2' })).toThrow();

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ id: '1', name: 'ok' }));
  });

  it('throws a clear error when data has an extra undeclared key instead of silently stripping it', () => {
    expect(() => printJsonLine(schema, { id: '1', name: 'ok', secretColumn: 'leak' })).toThrow();
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });
});

describe('printJsonSchema', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  it('prints the schema as a draft-2020-12 JSON Schema document', () => {
    const schema = z.strictObject({ id: z.string() });
    printJsonSchema(schema);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
  });
});
