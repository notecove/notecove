import { Command } from 'commander';
import { jsonSchemaOption } from '../json-schema-option';

describe('jsonSchemaOption', () => {
  it('adds a --json-schema boolean flag to the command', () => {
    const command = jsonSchemaOption(new Command('test'));
    const option = command.options.find((o) => o.long === '--json-schema');

    expect(option).toBeDefined();
    expect(option?.description).toMatch(/json schema/i);
  });

  it('returns the same command instance for chaining', () => {
    const command = new Command('test');
    expect(jsonSchemaOption(command)).toBe(command);
  });
});
