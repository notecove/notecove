const { RuleTester } = require('eslint');
const tsParser = require('@typescript-eslint/parser');
const rule = require('../exhaustive-update-origin.cjs');

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: 'module',
  },
});

ruleTester.run('exhaustive-update-origin', rule, {
  valid: [
    // Handler with UpdateOrigin type annotation
    {
      code: `doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => { });`,
    },
    // Handler with no origin parameter (only captures update)
    {
      code: `doc.on('update', (update: Uint8Array) => { });`,
    },
    // Handler with no origin parameter (arrow shorthand)
    {
      code: `doc.on('update', (update) => { });`,
    },
    // Non-update event — rule should not trigger
    {
      code: `doc.on('destroy', (origin: unknown) => { });`,
    },
    // Named function with correct type
    {
      code: `doc.on('update', function handler(update: Uint8Array, origin: UpdateOrigin) { });`,
    },
    // Variable reference (can't check — skip)
    {
      code: `doc.on('update', updateHandler);`,
    },
  ],
  invalid: [
    // Handler with origin typed as unknown
    {
      code: `doc.on('update', (update: Uint8Array, origin: unknown) => { });`,
      errors: [{ messageId: 'useUpdateOriginType' }],
    },
    // Handler with origin typed as any
    {
      code: `doc.on('update', (update: Uint8Array, origin: any) => { });`,
      errors: [{ messageId: 'useUpdateOriginType' }],
    },
    // Handler with untyped origin parameter
    {
      code: `doc.on('update', (update: Uint8Array, origin) => { });`,
      errors: [{ messageId: 'useUpdateOriginType' }],
    },
    // Handler with wrong type
    {
      code: `doc.on('update', (update: Uint8Array, origin: string) => { });`,
      errors: [{ messageId: 'useUpdateOriginType' }],
    },
    // Named function with wrong type
    {
      code: `doc.on('update', function handler(update: Uint8Array, origin: unknown) { });`,
      errors: [{ messageId: 'useUpdateOriginType' }],
    },
  ],
});

console.log('All tests passed!');
