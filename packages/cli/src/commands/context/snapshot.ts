import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ContextSnapshotSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface SnapshotOptions {
  hotDays?: number;
  coldDays?: number;
  limit?: number;
  json?: boolean;
  jsonSchema?: boolean;
}

type HotItem = {
  id: string;
  title: string;
  type: 'note' | 'task';
  modified: string;
  momentumScore: number;
  editCount: number;
  openCount: number;
  preview?: string;
  slug?: string;
  stateName?: string;
  stateColor?: string;
};

type ColdItem = {
  id: string;
  title: string;
  type: 'note' | 'task';
  modified: string;
  daysSinceActivity: number;
  preview?: string;
  slug?: string;
  stateName?: string;
};

type WingItem = { id: string; title: string; type: 'note' | 'task' };
type Wing = { label: string; items: WingItem[] };

function formatHotItem(item: HotItem, titleMap: Map<string, string>): string {
  const date = new Date(item.modified).toLocaleDateString();
  const scoreLabel = chalk.cyan(`score:${item.momentumScore}`);
  const editsLabel = item.editCount > 0 ? chalk.dim(` edits:${item.editCount}`) : '';
  const typeLabel = item.type === 'task' ? chalk.yellow('[task]') : chalk.blue('[note]');
  const slugPart = item.slug ? chalk.dim(`${item.slug} — `) : '';
  const title = titleMap.get(item.id) ?? item.title;
  return `- ${typeLabel} ${slugPart}**${title}** ${scoreLabel}${editsLabel} (${date})`;
}

function formatColdItem(item: ColdItem): string {
  const date = new Date(item.modified).toLocaleDateString();
  const ageLabel = chalk.dim(`${item.daysSinceActivity}d idle`);
  const typeLabel = item.type === 'task' ? chalk.yellow('[task]') : chalk.blue('[note]');
  const slugPart = item.slug ? chalk.dim(`${item.slug} — `) : '';
  return `- ${typeLabel} ${slugPart}**${item.title}** ${ageLabel} (last: ${date})`;
}

export function createSnapshotCommand() {
  return jsonSchemaOption(
    new Command('snapshot')
      .description(
        'Show momentum-scored hot items, idle cold items, and co-activity clusters (wings).'
      )
      .option('--hot-days <n>', 'Hot window in days (default: 7)', (v) => parseInt(v, 10))
      .option('--cold-days <n>', 'Cold window in days (default: 30)', (v) => parseInt(v, 10))
      .option('--limit <n>', 'Max hot items to return (default: 20)', (v) => parseInt(v, 10))
      .option('--json', 'Output raw JSON')
  ).action(async (options: SnapshotOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(ContextSnapshotSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const opts: { hotDays?: number; coldDays?: number; limit?: number } = {};
    if (options.hotDays !== undefined) opts.hotDays = options.hotDays;
    if (options.coldDays !== undefined) opts.coldDays = options.coldDays;
    if (options.limit !== undefined) opts.limit = options.limit;

    try {
      const snapshot = await client.contextSnapshot(opts);

      if (options.json) {
        printJson(ContextSnapshotSchema, snapshot);
        return;
      }

      const hot = (snapshot.hot ?? []) as HotItem[];
      const cold = (snapshot.cold ?? []) as ColdItem[];
      const wings = (snapshot.wings ?? []) as Wing[];

      if (hot.length === 0 && cold.length === 0) {
        console.log(chalk.dim('No recent activity found.'));
        return;
      }

      // Build a title lookup from hot items for wings display
      const titleMap = new Map<string, string>();
      for (const item of hot) titleMap.set(item.id, item.title);

      if (hot.length > 0) {
        const { hotDays } = snapshot.window;
        console.log(chalk.bold(`\n## Hot Items — last ${hotDays} days\n`));
        for (const item of hot) {
          console.log(formatHotItem(item, titleMap));
        }
      }

      if (cold.length > 0) {
        const { coldDays } = snapshot.window;
        console.log(chalk.bold(`\n## Cold Items — idle ${coldDays}+ days\n`));
        for (const item of cold) {
          console.log(formatColdItem(item));
        }
      }

      if (wings.length > 0) {
        const multiItemWings = wings.filter((w) => w.items.length > 1);
        if (multiItemWings.length > 0) {
          console.log(chalk.bold('\n## Co-activity Clusters (Wings)\n'));
          multiItemWings.forEach((wing, i) => {
            console.log(chalk.dim(`Wing ${i + 1}: ${wing.label}`));
            for (const item of wing.items) {
              const title = titleMap.get(item.id) ?? item.title;
              console.log(`  - ${title}`);
            }
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get context snapshot:'), message);
      process.exit(1);
    }
  });
}
