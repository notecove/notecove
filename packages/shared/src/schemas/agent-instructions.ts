/**
 * `agent-instructions` --json schema (gh#123 Phase 12).
 *
 * buildAgentInstructions() in packages/cli/src/commands/agent-instructions.ts
 * is a purely local/static builder (no server call) with an already fully,
 * explicitly-typed AgentInstructionsData interface — this schema is a direct
 * mechanical zod mirror of that interface, not a correctness fix.
 */
import { z } from 'zod';

export const AgentInstructionsDataSchema = z.strictObject({
  linkSyntax: z.strictObject({
    taskLink: z.string(),
    noteLink: z.string(),
    headingLink: z.string(),
    folderLink: z.string(),
    derivingLongId: z.string(),
    examples: z.array(z.string()),
  }),
  jsonDiscovery: z.strictObject({
    description: z.string(),
    examples: z.array(z.string()),
  }),
  mcpSetup: z.strictObject({
    description: z.string(),
    command: z.string(),
  }),
  stdinInput: z.strictObject({
    description: z.string(),
    supportedCommands: z.array(z.string()),
    examples: z.array(z.string()),
    heredocHint: z.string(),
  }),
  pagination: z.strictObject({
    callout: z.string(),
    commandsWithLimits: z.array(z.strictObject({ command: z.string(), defaultLimit: z.number() })),
    noLimitCommands: z.array(z.string()),
  }),
  noteFormats: z.strictObject({
    markdownWithComments: z.string(),
  }),
  channelMessaging: z.strictObject({
    description: z.string(),
    commands: z.array(z.strictObject({ command: z.string(), description: z.string() })),
    pollingPattern: z.string(),
    example: z.string(),
  }),
  inlineComments: z.strictObject({
    lineCountingWorkflow: z.string(),
    flags: z.array(z.strictObject({ flag: z.string(), description: z.string() })),
    markTextTip: z.string(),
  }),
  diffEditing: z.strictObject({
    description: z.string(),
    mcpFlag: z.string(),
    shellFlag: z.string(),
    mcpExample: z.string(),
    shellExample: z.string(),
    errorHint: z.string(),
  }),
  headingLinkWorkflow: z.strictObject({
    description: z.string(),
    steps: z.array(z.string()),
    example: z.string(),
    caveat: z.string(),
  }),
  attachmentInsertion: z.strictObject({
    overview: z.string(),
    markdownInsertion: z.strictObject({
      description: z.string(),
      steps: z.array(z.string()),
      example: z.string(),
    }),
    nodeInsertion: z.strictObject({
      description: z.string(),
      steps: z.array(z.string()),
      nodeSchemas: z.array(
        z.strictObject({ type: z.string(), attrs: z.string(), note: z.string().optional() })
      ),
      imageIdFormat: z.string(),
      example: z.string(),
    }),
    taskEquivalent: z.string(),
  }),
});

export type AgentInstructionsData = z.infer<typeof AgentInstructionsDataSchema>;
