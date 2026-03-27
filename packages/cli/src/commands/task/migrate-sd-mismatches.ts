import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface MigrateSdMismatchesOptions {
  dryRun?: boolean;
  json?: boolean;
}

export const migrateSdMismatchesCommand = new Command('migrate-sd-mismatches')
  .description(
    'Find tasks whose SD does not match their project SD (NB→NOTE migration artifacts) and fix them'
  )
  .option('--dry-run', 'List mismatches without fixing them')
  .option('--json', 'Output results as JSON')
  .action(async (options: MigrateSdMismatchesOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      // Fetch all tasks (no project filter) and all projects
      const [tasks, projects] = await Promise.all([
        client.listTasks({ limit: 10000 }),
        client.listProjects(),
      ]);

      // Build a map from projectId → project for quick lookup
      const projectById = new Map(projects.map((p) => [p.id, p]));

      // Find tasks where task.sdId !== project.sdId
      const mismatches = tasks.filter((task) => {
        if (!task.sdId) return false;
        const project = projectById.get(task.projectId);
        if (!project) return false;
        return task.sdId !== project.sdId;
      });

      if (options.json) {
        const result = {
          totalTasks: tasks.length,
          mismatchCount: mismatches.length,
          mismatches: mismatches.map((t) => {
            const project = projectById.get(t.projectId)!;
            return {
              taskId: t.id,
              taskSlug: t.slug.full,
              taskTitle: t.title,
              taskSdId: t.sdId,
              projectSlugPrefix: project.slugPrefix,
              projectSdId: project.sdId,
            };
          }),
        };
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      if (mismatches.length === 0) {
        console.log(chalk.green('No SD mismatches found. All tasks are in the correct SD.'));
        return;
      }

      console.log(chalk.bold(`\nFound ${mismatches.length} task(s) with SD mismatches:\n`));

      for (const task of mismatches) {
        const project = projectById.get(task.projectId)!;
        console.log(
          `  ${chalk.cyan(task.slug.full)} ${chalk.gray(task.title)}\n` +
            `    task SD: ${chalk.yellow(task.sdId)} → project SD: ${chalk.green(project.sdId)}`
        );
      }
      console.log();

      if (options.dryRun) {
        console.log(chalk.yellow('Dry run — no changes made. Re-run without --dry-run to fix.'));
        return;
      }

      console.log(chalk.bold('Migrating tasks to correct SDs...\n'));

      let succeeded = 0;
      let failed = 0;

      for (const task of mismatches) {
        const project = projectById.get(task.projectId)!;
        try {
          await client.moveTaskToProject(task.id, project.slugPrefix);
          console.log(
            `  ${chalk.green('✓')} ${chalk.cyan(task.slug.full)} migrated to SD ${project.sdId}`
          );
          succeeded++;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`  ${chalk.red('✗')} ${chalk.cyan(task.slug.full)} failed: ${message}`);
          failed++;
        }
      }

      console.log();
      if (failed === 0) {
        console.log(chalk.green(`All ${succeeded} task(s) migrated successfully.`));
      } else {
        console.log(chalk.yellow(`${succeeded} succeeded, ${chalk.red(String(failed))} failed.`));
        process.exit(1);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed:'), message);
      process.exit(1);
    }
  });
