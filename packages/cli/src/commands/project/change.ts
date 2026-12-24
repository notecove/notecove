import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { PROJECT_CHANGE_FORMAT } from '../../utils/json-format.js';
import { ProjectChangeResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface ChangeProjectOptions {
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
  // Project settings
  name?: string;
  description?: string;
  clearDescription?: boolean;
  defaultFolder?: string | false;
  fieldVisibility?: string[];
  // State operations
  addState?: boolean;
  updateState?: string;
  removeState?: string;
  stateId?: string;
  stateName?: string;
  stateColor?: string;
  terminal?: boolean;
  // Type operations
  addType?: boolean;
  updateType?: string;
  removeType?: string;
  typeId?: string;
  typeName?: string;
  icon?: string;
  // Shared
  order?: number;
}

/** Validates settings flags (exits on bad input) and returns the PATCH bodies to send, in order. */
function buildSettingsBodies(options: ChangeProjectOptions): Array<Record<string, unknown>> {
  const bad = (message: string): never => {
    console.error(chalk.red(message));
    return process.exit(1);
  };
  const updates: Record<string, unknown> = {};
  if (options.name !== undefined) {
    if (options.name.trim() === '') bad('--name must not be blank');
    updates['name'] = options.name;
  }
  if (options.description !== undefined && options.clearDescription) {
    bad('--description and --clear-description cannot be combined');
  }
  if (options.description !== undefined) updates['description'] = options.description;
  if (options.clearDescription) updates['description'] = null;
  if (options.defaultFolder === false) updates['defaultFolderId'] = null;
  else if (options.defaultFolder !== undefined) updates['defaultFolderId'] = options.defaultFolder;

  const bodies: Array<Record<string, unknown>> = [];
  if (Object.keys(updates).length > 0) bodies.push({ operation: 'updateProject', updates });
  for (const spec of options.fieldVisibility ?? []) {
    const [field, value, ...rest] = spec.split('=');
    if (!field || rest.length > 0 || (value !== 'true' && value !== 'false')) {
      bad(`--field-visibility expects <field>=<true|false> (got: ${spec})`);
    }
    bodies.push({ operation: 'setFieldVisibility', field, visible: value === 'true' });
  }
  return bodies;
}

function createChangeCommand() {
  return (
    jsonSchemaOption(new Command('change'))
      .description('Change project configuration (settings, states and types)')
      .argument('[slug-prefix]', 'Project slug prefix (e.g., PLAI)')
      // Project settings
      .option('--name <name>', 'Rename the project')
      .option('--description <text>', 'Set the project description')
      .option('--clear-description', 'Remove the project description')
      .option('--default-folder <folder-id>', 'Set the default folder for new tasks')
      .option('--no-default-folder', 'Clear the default folder')
      .option(
        '--field-visibility <field=bool>',
        'Show/hide a task-card field, e.g. assignee=true (repeatable)',
        (value: string, previous: string[] = []) => [...previous, value]
      )
      // State operations
      .option('--add-state', 'Add a new state')
      .option('--update-state <state-id>', 'Update an existing state by ID')
      .option('--remove-state <state-id>', 'Remove a state by ID')
      .option('--state-id <id>', 'State ID (for --add-state)')
      .option('--state-name <name>', 'State name')
      .option('--state-color <color>', 'State color (e.g., #8B5CF6)')
      .option('--terminal', 'Mark state as terminal (completed tasks)')
      .option('--no-terminal', 'Unmark state as terminal')
      .option('--order <n>', 'Display order position (integer)', parseInt)
      // Type operations
      .option('--add-type', 'Add a new task type')
      .option('--update-type <type-id>', 'Update an existing type by ID')
      .option('--remove-type <type-id>', 'Remove a type by ID')
      .option('--type-id <id>', 'Type ID (for --add-type)')
      .option('--type-name <name>', 'Type name')
      .option('--icon <icon>', 'Type icon (emoji)')
      // Output
      .option('--json', 'Output as JSON')
      .option('--json-format', 'Describe the --json output schema and exit')
      .action(async (slugArg: string | undefined, options: ChangeProjectOptions) => {
        if (options.jsonFormat) {
          console.log(PROJECT_CHANGE_FORMAT);
          return;
        }
        if (options.jsonSchema) {
          printJsonSchema(ProjectChangeResponseSchema);
          return;
        }
        if (slugArg === undefined) {
          console.error("error: missing required argument 'slug-prefix'");
          process.exit(1);
        }
        const slugPrefix = slugArg;

        const settingsBodies = buildSettingsBodies(options);
        const hasStateTypeOp = Boolean(
          options.addState ||
          options.updateState ||
          options.removeState ||
          options.addType ||
          options.updateType ||
          options.removeType
        );
        if (settingsBodies.length > 0 && hasStateTypeOp) {
          console.error(
            chalk.red('Project settings cannot be combined with state or type operations')
          );
          process.exit(1);
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          if (settingsBodies.length > 0) {
            const results = [];
            for (const settingsBody of settingsBodies) {
              results.push(await client.changeProject(slugPrefix, settingsBody));
            }
            if (options.json) {
              for (const r of results) printJson(ProjectChangeResponseSchema, r);
              return;
            }
            console.log(chalk.green(`✓ Project ${slugPrefix} updated`));
            return;
          }

          let body: Record<string, unknown>;

          if (options.addState) {
            if (!options.stateId || !options.stateName || !options.stateColor) {
              console.error(
                chalk.red('--add-state requires --state-id, --state-name, and --state-color')
              );
              process.exit(1);
            }
            body = {
              operation: 'addState',
              state: {
                id: options.stateId,
                name: options.stateName,
                color: options.stateColor,
                isTerminal: options.terminal ?? false,
                ...(options.order !== undefined ? { order: options.order } : {}),
              },
            };
          } else if (options.updateState) {
            const updates: Record<string, unknown> = {};
            if (options.stateName !== undefined) updates['name'] = options.stateName;
            if (options.stateColor !== undefined) updates['color'] = options.stateColor;
            if (options.terminal !== undefined) updates['isTerminal'] = options.terminal;
            if (options.order !== undefined) updates['order'] = options.order;
            if (Object.keys(updates).length === 0) {
              console.error(
                chalk.red(
                  '--update-state requires at least one of: --state-name, --state-color, --terminal/--no-terminal, --order'
                )
              );
              process.exit(1);
            }
            body = { operation: 'updateState', stateId: options.updateState, updates };
          } else if (options.removeState) {
            body = { operation: 'removeState', stateId: options.removeState };
          } else if (options.addType) {
            if (!options.typeId || !options.typeName) {
              console.error(chalk.red('--add-type requires --type-id and --type-name'));
              process.exit(1);
            }
            body = {
              operation: 'addType',
              type: {
                id: options.typeId,
                name: options.typeName,
                ...(options.icon ? { icon: options.icon } : {}),
                ...(options.order !== undefined ? { order: options.order } : {}),
              },
            };
          } else if (options.updateType) {
            const updates: Record<string, unknown> = {};
            if (options.typeName !== undefined) updates['name'] = options.typeName;
            if (options.icon !== undefined) updates['icon'] = options.icon;
            if (options.order !== undefined) updates['order'] = options.order;
            if (Object.keys(updates).length === 0) {
              console.error(
                chalk.red('--update-type requires at least one of: --type-name, --icon, --order')
              );
              process.exit(1);
            }
            body = { operation: 'updateType', typeId: options.updateType, updates };
          } else if (options.removeType) {
            body = { operation: 'removeType', typeId: options.removeType };
          } else {
            console.error(
              chalk.red(
                'Specify an operation: --name, --description, --default-folder, --field-visibility, --add-state, --update-state, --remove-state, --add-type, --update-type, or --remove-type'
              )
            );
            process.exit(1);
          }

          const result = await client.changeProject(slugPrefix, body);

          if (options.json) {
            printJson(ProjectChangeResponseSchema, result);
            return;
          }

          console.log(chalk.green(`✓ Project ${slugPrefix} updated`));
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to change project:'), message);
          process.exit(1);
        }
      })
  );
}

export const changeCommand = createChangeCommand();
