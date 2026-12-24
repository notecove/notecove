import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { AttachmentListResponseSchema } from '@notecove/shared/schemas';

interface AttachmentsOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export const attachmentsCommand = jsonSchemaOption(
  new Command('attachments')
    .description('List attachments on a note')
    .argument('<id>', 'Note ID')
    .option('--json', 'Output as JSON')
).action(async (id: string, options: AttachmentsOptions) => {
  if (options.jsonSchema) {
    printJsonSchema(AttachmentListResponseSchema);
    return;
  }

  const { config } = getConfigOrFail();
  const client = await getClient(config);

  const result = await client.getNoteAttachments(id);

  if (options.json) {
    printJson(AttachmentListResponseSchema, result);
    return;
  }

  if (result.attachments.length === 0) {
    console.log('No attachments');
    return;
  }

  for (const att of result.attachments) {
    const label = att.filename ?? att.alt ?? att.attachmentId;
    console.log(`${att.type}\t${att.attachmentId}\t${label}`);
  }
});
