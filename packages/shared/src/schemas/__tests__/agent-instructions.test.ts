import { AgentInstructionsDataSchema } from '../agent-instructions.js';

function valid(): unknown {
  return {
    linkSyntax: {
      taskLink: 'x',
      noteLink: 'x',
      headingLink: 'x',
      folderLink: 'x',
      derivingLongId: 'x',
      examples: ['a'],
    },
    jsonDiscovery: { description: 'x', examples: ['a'] },
    mcpSetup: { description: 'x', command: 'x' },
    stdinInput: {
      description: 'x',
      supportedCommands: ['a'],
      examples: ['a'],
      heredocHint: 'x',
    },
    pagination: {
      callout: 'x',
      commandsWithLimits: [{ command: 'note list', defaultLimit: 50 }],
      noLimitCommands: ['a'],
    },
    noteFormats: { markdownWithComments: 'x' },
    channelMessaging: {
      description: 'x',
      commands: [{ command: 'channel messages <id> --since <cursor>', description: 'x' }],
      pollingPattern: 'x',
      example: 'x',
    },
    inlineComments: {
      lineCountingWorkflow: 'x',
      flags: [{ flag: '--line', description: 'x' }],
      markTextTip: 'x',
    },
    diffEditing: {
      description: 'x',
      mcpFlag: 'x',
      shellFlag: 'x',
      mcpExample: 'x',
      shellExample: 'x',
      errorHint: 'x',
    },
    headingLinkWorkflow: { description: 'x', steps: ['a'], example: 'x', caveat: 'x' },
    attachmentInsertion: {
      overview: 'x',
      markdownInsertion: { description: 'x', steps: ['a'], example: 'x' },
      nodeInsertion: {
        description: 'x',
        steps: ['a'],
        nodeSchemas: [{ type: 'image', attrs: 'x', note: 'x' }],
        imageIdFormat: 'x',
        example: 'x',
      },
      taskEquivalent: 'x',
    },
  };
}

describe('AgentInstructionsDataSchema', () => {
  it('parses a valid agent-instructions payload', () => {
    expect(() => AgentInstructionsDataSchema.parse(valid())).not.toThrow();
  });

  it('parses nodeSchemas entries without the optional note field', () => {
    const v = valid() as Record<string, { nodeInsertion: { nodeSchemas: unknown[] } }>;
    v['attachmentInsertion'].nodeInsertion.nodeSchemas = [{ type: 'file', attrs: 'x' }];
    expect(() => AgentInstructionsDataSchema.parse(v)).not.toThrow();
  });

  it('rejects a missing top-level section', () => {
    const { mcpSetup: _m, ...rest } = valid() as Record<string, unknown>;
    expect(() => AgentInstructionsDataSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => AgentInstructionsDataSchema.parse({ ...valid(), extra: 1 })).toThrow();
  });

  it('rejects an unrecognized key within a nested section', () => {
    const v = valid() as Record<string, Record<string, unknown>>;
    v['mcpSetup'] = { ...v['mcpSetup'], extra: 1 };
    expect(() => AgentInstructionsDataSchema.parse(v)).toThrow();
  });
});
