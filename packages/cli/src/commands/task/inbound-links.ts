import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  coloredDot,
} from '../../utils/index.js';
import { TASK_INBOUND_LINKS_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskInboundLinksResultSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

type InboundLinkType = 'all' | 'notes' | 'tasks';

interface InboundLinksOptions {
  project?: string;
  type?: InboundLinkType;
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

export function createInboundLinksCommand(): Command {
  return jsonSchemaOption(
    new Command('inbound-links')
      .description('List notes and tasks that contain a link pointing to this task')
      .argument('<slug>', 'Task slug or ID')
      .option('--project <slug>', 'Project slug prefix (inferred from task slug if omitted)')
      .option('--type <type>', 'Filter by source type: all, notes, tasks (default: all)')
      .option('--json', 'Output as JSON')
      .option('--json-format', 'Describe the --json output schema and exit')
  ).action(async (slug: string, options: InboundLinksOptions) => {
    if (options.jsonFormat) {
      console.log(TASK_INBOUND_LINKS_FORMAT);
      return;
    }

    if (options.jsonSchema) {
      printJsonSchema(TaskInboundLinksResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const projectSlug = getProjectSlug(config, options.project, slug);
    const taskId = await resolveSlugOrExit(client, slug, projectSlug);
    const type: InboundLinkType = options.type ?? 'all';
    const result = await client.getTaskInboundLinks(taskId, type);

    if (options.json) {
      printJson(TaskInboundLinksResultSchema, result);
      return;
    }

    if (result.backlinks.length === 0) {
      console.log(chalk.dim('No inbound links found.'));
      return;
    }

    for (const item of result.backlinks) {
      const idDisplay = chalk.cyan(item.id.slice(0, 8));
      const title = chalk.bold(item.title);
      const snippet = item.contentPreview ? chalk.dim(item.contentPreview.slice(0, 80)) : '';

      if (item.task) {
        const dot = coloredDot(item.task.stateColor);
        const prefix = chalk.dim(item.task.projectSlugPrefix);
        const state = chalk.dim(item.task.stateName);
        console.log(`${dot} ${prefix}  ${state}  ${idDisplay}  ${title}`);
      } else {
        console.log(`note  ${idDisplay}  ${title}`);
      }

      if (snippet) {
        console.log(`      ${snippet}`);
      }
    }
  });
}
