import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';

interface AttachmentsOptions {
  json?: boolean;
}

export const attachmentsCommand = new Command('attachments')
  .description('List attachments on a note')
  .argument('<id>', 'Note ID')
  .option('--json', 'Output as JSON')
  .action(async (id: string, options: AttachmentsOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const result = await client.getNoteAttachments(id);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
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
