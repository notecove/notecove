#!/usr/bin/env node

/**
 * Smart Folder Debug Tool
 *
 * Interactive tool for testing the query engine before UI exists.
 * Accepts FilterConfig as JSON, displays generated SQL, and can execute
 * against a NoteCove database.
 *
 * Usage:
 *   node tools/smart-folder-debug.cjs --filter '{"version":1,...}' [--sort '{"field":"modified",...}'] [--db path/to/notecove.db] [--smart-folder-id sf-123]
 *   node tools/smart-folder-debug.cjs --sql-only --filter '...'
 *
 * @see plans/virtual-folders/plan-final.md Phase 2.5
 */

const { parseArgs } = require('node:util');
const path = require('node:path');

async function main() {
  const { values } = parseArgs({
    options: {
      filter: { type: 'string' },
      sort: { type: 'string' },
      db: { type: 'string' },
      'smart-folder-id': { type: 'string', default: 'debug-sf' },
      'folder-id': { type: 'string' },
      'sql-only': { type: 'boolean', default: false },
      limit: { type: 'string', default: '50' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help || (!values.filter && !values['folder-id'])) {
    console.log(`
Smart Folder Debug Tool - Test query engine without UI

Usage:
  # Show SQL for a smart folder query
  node tools/smart-folder-debug.cjs --filter '{"version":1,"itemTypes":["note","task"],"folderIds":null,"includeSubfolders":false,"tagFilter":null,"task":null,"textSearch":null,"createdAfter":null,"createdBefore":null,"modifiedAfter":null,"modifiedBefore":null,"combineMode":"and"}'

  # Show SQL for a folder view query
  node tools/smart-folder-debug.cjs --folder-id abc123

  # Execute against a database
  node tools/smart-folder-debug.cjs --filter '...' --db path/to/notecove.db

  # Custom sort
  node tools/smart-folder-debug.cjs --filter '...' --sort '{"field":"title","direction":"asc"}'

Options:
  --filter <json>          FilterConfig JSON
  --sort <json>            SortConfig JSON (default: modified desc)
  --folder-id <id>         Build a folder view query instead of smart folder
  --smart-folder-id <id>   Smart folder ID for sort context (default: debug-sf)
  --db <path>              Path to SQLite database file (execute query)
  --sql-only               Only show SQL, don't execute
  --limit <n>              Max results (default: 50)
  --help                   Show this help
    `);
    process.exit(0);
  }

  // Dynamically load the shared package (built JS)
  const sharedPath = path.resolve(__dirname, '../packages/shared/dist/esm');
  let buildFilterSQL, buildSortSQL, buildSmartFolderQuery, buildFolderViewQuery;

  try {
    const filters = await import(path.join(sharedPath, 'filters/index.js'));
    buildFilterSQL = filters.buildFilterSQL;
    buildSortSQL = filters.buildSortSQL;
    buildSmartFolderQuery = filters.buildSmartFolderQuery;
    buildFolderViewQuery = filters.buildFolderViewQuery;
  } catch (e) {
    console.error('Failed to load @notecove/shared. Run "pnpm --filter @notecove/shared build" first.');
    console.error(e.message);
    process.exit(1);
  }

  const sortConfig = values.sort
    ? JSON.parse(values.sort)
    : { field: 'modified', direction: 'desc' };
  const limit = parseInt(values.limit, 10);

  let queryResult;

  if (values['folder-id']) {
    // Folder view query
    queryResult = buildFolderViewQuery(
      values['folder-id'],
      sortConfig,
      undefined,
      { limit }
    );
    console.log('\n=== Folder View Query ===');
    console.log(`Folder ID: ${values['folder-id']}`);
  } else {
    // Smart folder query
    const filterConfig = JSON.parse(values.filter);
    queryResult = buildSmartFolderQuery(
      values['smart-folder-id'],
      filterConfig,
      sortConfig,
      { limit }
    );
    console.log('\n=== Smart Folder Query ===');
    console.log(`Smart Folder ID: ${values['smart-folder-id']}`);
    console.log(`Filter: ${JSON.stringify(filterConfig, null, 2)}`);
  }

  console.log(`Sort: ${JSON.stringify(sortConfig, null, 2)}`);
  console.log(`\n--- Generated SQL ---`);
  console.log(queryResult.sql);
  console.log(`\n--- Parameters ---`);
  console.log(JSON.stringify(queryResult.params));

  if (values['sql-only'] || !values.db) {
    if (!values.db) {
      console.log('\n(Use --db <path> to execute against a database)');
    }
    return;
  }

  // Execute against database
  try {
    const Database = require('better-sqlite3');
    const db = new Database(values.db, { readonly: true });
    const stmt = db.prepare(queryResult.sql);
    const rows = stmt.all(...queryResult.params);

    console.log(`\n--- Results (${rows.length} rows) ---`);
    for (const row of rows) {
      const type = row.item_type === 'task' ? '📋' : '📝';
      const pin = row.pinned ? '📌 ' : '';
      console.log(`  ${type} ${pin}${row.title} (${row.id})`);
      if (row.item_type === 'task') {
        console.log(`     project=${row.project_id} state=${row.state_id} priority=${row.priority}`);
      }
      console.log(`     folder=${row.folder_id} modified=${new Date(row.modified).toISOString()}`);
    }

    db.close();
  } catch (e) {
    console.error(`\nFailed to execute query: ${e.message}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
