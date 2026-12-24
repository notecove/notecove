import type { DatabaseAdapter } from '@notecove/shared';
import type { CatalogRecord, CatalogProjectState, CatalogProjectType } from '@notecove/shared';

interface NoteRow {
  id: string;
  sd_id: string;
  title: string;
  folder_id: string | null;
  created: number;
  modified: number;
  deleted: number;
  pinned: number;
  content_preview: string;
  content_text: string;
  list_position: string | null;
  folder_list_position: string | null;
  headings_json: string | null;
}

interface TaskRow extends NoteRow {
  project_id: string;
  state_id: string;
  priority: number;
  type_id: string | null;
  type_ids_json: string | null;
  parent_task_id: string | null;
  position: string | null;
  task_list_position: string | null;
  task_folder_list_position: string | null;
  assignee_id: string | null;
  task_created: number;
  task_modified: number;
}

interface FolderRow {
  id: string;
  sd_id: string;
  name: string;
  parent_id: string | null;
  order: number;
  deleted: number;
}

interface ProjectRow {
  id: string;
  sd_id: string;
  name: string;
  slug_prefix: string;
  description: string | null;
  default_folder_id: string | null;
  deleted: number;
  purged: number;
  created: number;
  modified: number;
  sort_order: number;
}

interface ProjectStateRow {
  project_id: string;
  id: string;
  name: string;
  color: string;
  is_terminal: number;
  sort_order: number;
}

interface ProjectTypeRow {
  project_id: string;
  id: string;
  name: string;
  icon: string | null;
  sort_order: number;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export async function getCatalogRecords(
  adapter: DatabaseAdapter,
  sdKeys: string[]
): Promise<CatalogRecord[]> {
  if (sdKeys.length === 0) return [];

  const ph = placeholders(sdKeys.length);
  const records: CatalogRecord[] = [];

  // Notes (excluding those that are tasks)
  const noteRows = await adapter.all<NoteRow>(
    `SELECT n.id, n.sd_id, n.title, n.folder_id, n.created, n.modified, n.deleted, n.pinned,
            n.content_preview, n.content_text, n.list_position, n.folder_list_position, n.headings_json
     FROM notes n
     LEFT JOIN tasks t ON t.note_id = n.id
     WHERE n.sd_id IN (${ph})
     AND t.note_id IS NULL`,
    sdKeys
  );
  for (const r of noteRows) {
    records.push({
      itemType: 'note',
      id: r.id,
      sdKey: r.sd_id,
      title: r.title,
      folderId: r.folder_id,
      created: Math.trunc(r.created),
      modified: Math.trunc(r.modified),
      deleted: r.deleted !== 0,
      pinned: r.pinned !== 0,
      contentPreview: r.content_preview,
      contentText: r.content_text,
      listPosition: r.list_position,
      folderListPosition: r.folder_list_position,
      headingsJson: r.headings_json,
    });
  }

  // Tasks (join notes + tasks)
  const taskRows = await adapter.all<TaskRow>(
    `SELECT n.id, n.sd_id, n.title, n.folder_id, n.created, n.modified, n.deleted, n.pinned,
            n.content_preview, n.content_text, n.list_position, n.folder_list_position, n.headings_json,
            t.project_id, t.state_id, t.priority, t.type_id, t.type_ids_json, t.parent_task_id,
            t.position, t.list_position AS task_list_position, t.folder_list_position AS task_folder_list_position,
            t.assignee_id, t.created AS task_created, t.modified AS task_modified
     FROM notes n
     JOIN tasks t ON t.note_id = n.id
     WHERE n.sd_id IN (${ph})`,
    sdKeys
  );
  for (const r of taskRows) {
    records.push({
      itemType: 'task',
      id: r.id,
      sdKey: r.sd_id,
      title: r.title,
      folderId: r.folder_id,
      created: Math.trunc(r.created),
      modified: Math.trunc(r.modified),
      deleted: r.deleted !== 0,
      pinned: r.pinned !== 0,
      contentPreview: r.content_preview,
      contentText: r.content_text,
      listPosition: r.list_position,
      folderListPosition: r.folder_list_position,
      headingsJson: r.headings_json,
      projectId: r.project_id,
      stateId: r.state_id,
      priority: r.priority,
      typeId: r.type_id,
      typeIdsJson: r.type_ids_json,
      parentTaskId: r.parent_task_id,
      position: r.position,
      taskListPosition: r.task_list_position,
      taskFolderListPosition: r.task_folder_list_position,
      assigneeId: r.assignee_id,
      taskCreated: Math.trunc(r.task_created),
      taskModified: Math.trunc(r.task_modified),
    });
  }

  // Folders
  const folderRows = await adapter.all<FolderRow>(
    `SELECT id, sd_id, name, parent_id, "order", deleted FROM folders WHERE sd_id IN (${ph})`,
    sdKeys
  );
  for (const r of folderRows) {
    records.push({
      itemType: 'folder',
      id: r.id,
      sdKey: r.sd_id,
      name: r.name,
      parentId: r.parent_id,
      order: r.order,
      deleted: r.deleted !== 0,
    });
  }

  // Projects
  const projectRows = await adapter.all<ProjectRow>(
    `SELECT id, sd_id, name, slug_prefix, description, default_folder_id,
            deleted, purged, created, modified, sort_order
     FROM projects WHERE sd_id IN (${ph})`,
    sdKeys
  );

  if (projectRows.length > 0) {
    const projectIds = projectRows.map((p) => p.id);
    const projPh = placeholders(projectIds.length);

    const stateRows = await adapter.all<ProjectStateRow>(
      `SELECT project_id, id, name, color, is_terminal, sort_order
       FROM project_states WHERE project_id IN (${projPh})`,
      projectIds
    );
    const typeRows = await adapter.all<ProjectTypeRow>(
      `SELECT project_id, id, name, icon, sort_order
       FROM project_types WHERE project_id IN (${projPh})`,
      projectIds
    );

    const statesByProject = new Map<string, CatalogProjectState[]>();
    for (const s of stateRows) {
      if (!statesByProject.has(s.project_id)) statesByProject.set(s.project_id, []);
      statesByProject.get(s.project_id)!.push({
        id: s.id,
        name: s.name,
        color: s.color,
        isTerminal: s.is_terminal !== 0,
        sortOrder: s.sort_order,
      });
    }

    const typesByProject = new Map<string, CatalogProjectType[]>();
    for (const t of typeRows) {
      if (!typesByProject.has(t.project_id)) typesByProject.set(t.project_id, []);
      typesByProject.get(t.project_id)!.push({
        id: t.id,
        name: t.name,
        icon: t.icon,
        sortOrder: t.sort_order,
      });
    }

    for (const p of projectRows) {
      records.push({
        itemType: 'project',
        id: p.id,
        sdKey: p.sd_id,
        name: p.name,
        slugPrefix: p.slug_prefix,
        description: p.description,
        defaultFolderId: p.default_folder_id,
        deleted: p.deleted !== 0,
        purged: p.purged !== 0,
        created: Math.trunc(p.created),
        modified: Math.trunc(p.modified),
        sortOrder: p.sort_order,
        states: statesByProject.get(p.id) ?? [],
        types: typesByProject.get(p.id) ?? [],
      });
    }
  }

  return records;
}

export async function upsertRecord(adapter: DatabaseAdapter, record: CatalogRecord): Promise<void> {
  switch (record.itemType) {
    case 'note':
      await upsertNoteRow(adapter, record);
      break;
    case 'task':
      await upsertTaskRows(adapter, record);
      break;
    case 'folder':
      await upsertFolderRow(adapter, record);
      break;
    case 'project':
      await upsertProjectRows(adapter, record);
      break;
  }
}

async function upsertNoteRow(
  adapter: DatabaseAdapter,
  r: Extract<CatalogRecord, { itemType: 'note' | 'task' }>
): Promise<void> {
  await adapter.exec(
    `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned,
                        content_preview, content_text, list_position, folder_list_position, headings_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title              = CASE WHEN excluded.modified > notes.modified THEN excluded.title              ELSE notes.title              END,
       sd_id              = CASE WHEN excluded.modified > notes.modified THEN excluded.sd_id              ELSE notes.sd_id              END,
       folder_id          = CASE WHEN excluded.modified > notes.modified THEN excluded.folder_id          ELSE notes.folder_id          END,
       created            = CASE WHEN excluded.modified > notes.modified THEN excluded.created            ELSE notes.created            END,
       modified           = CASE WHEN excluded.modified > notes.modified THEN excluded.modified           ELSE notes.modified           END,
       deleted            = CASE WHEN excluded.modified > notes.modified THEN excluded.deleted            ELSE notes.deleted            END,
       pinned             = CASE WHEN excluded.modified > notes.modified THEN excluded.pinned             ELSE notes.pinned             END,
       content_preview    = CASE WHEN excluded.modified > notes.modified THEN excluded.content_preview    ELSE notes.content_preview    END,
       content_text       = CASE WHEN excluded.modified > notes.modified THEN excluded.content_text       ELSE notes.content_text       END,
       list_position      = CASE WHEN excluded.modified > notes.modified THEN excluded.list_position      ELSE notes.list_position      END,
       folder_list_position = CASE WHEN excluded.modified > notes.modified THEN excluded.folder_list_position ELSE notes.folder_list_position END,
       headings_json      = CASE WHEN excluded.modified > notes.modified THEN excluded.headings_json      ELSE notes.headings_json      END`,
    [
      r.id,
      r.title,
      r.sdKey,
      r.folderId,
      r.created,
      r.modified,
      r.deleted ? 1 : 0,
      r.pinned ? 1 : 0,
      r.contentPreview,
      r.contentText,
      r.listPosition ?? null,
      r.folderListPosition ?? null,
      r.headingsJson ?? null,
    ]
  );
}

async function upsertTaskRows(
  adapter: DatabaseAdapter,
  r: Extract<CatalogRecord, { itemType: 'task' }>
): Promise<void> {
  // Upsert the note row first (tie-break by note.modified)
  await upsertNoteRow(adapter, r);

  // Upsert the task row (tie-break by task.modified)
  await adapter.exec(
    `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, type_ids_json,
                        parent_task_id, position, list_position, folder_list_position,
                        assignee_id, created, modified)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(note_id) DO UPDATE SET
       project_id         = CASE WHEN excluded.modified > tasks.modified THEN excluded.project_id         ELSE tasks.project_id         END,
       state_id           = CASE WHEN excluded.modified > tasks.modified THEN excluded.state_id           ELSE tasks.state_id           END,
       priority           = CASE WHEN excluded.modified > tasks.modified THEN excluded.priority           ELSE tasks.priority           END,
       type_id            = CASE WHEN excluded.modified > tasks.modified THEN excluded.type_id            ELSE tasks.type_id            END,
       type_ids_json      = CASE WHEN excluded.modified > tasks.modified THEN excluded.type_ids_json      ELSE tasks.type_ids_json      END,
       parent_task_id     = CASE WHEN excluded.modified > tasks.modified THEN excluded.parent_task_id     ELSE tasks.parent_task_id     END,
       position           = CASE WHEN excluded.modified > tasks.modified THEN excluded.position           ELSE tasks.position           END,
       list_position      = CASE WHEN excluded.modified > tasks.modified THEN excluded.list_position      ELSE tasks.list_position      END,
       folder_list_position = CASE WHEN excluded.modified > tasks.modified THEN excluded.folder_list_position ELSE tasks.folder_list_position END,
       assignee_id        = CASE WHEN excluded.modified > tasks.modified THEN excluded.assignee_id        ELSE tasks.assignee_id        END,
       created            = CASE WHEN excluded.modified > tasks.modified THEN excluded.created            ELSE tasks.created            END,
       modified           = CASE WHEN excluded.modified > tasks.modified THEN excluded.modified           ELSE tasks.modified           END`,
    [
      r.id,
      r.projectId,
      r.stateId,
      r.priority,
      r.typeId ?? null,
      r.typeIdsJson ?? null,
      r.parentTaskId ?? null,
      r.position ?? null,
      r.taskListPosition ?? null,
      r.taskFolderListPosition ?? null,
      r.assigneeId ?? null,
      r.taskCreated,
      r.taskModified,
    ]
  );
}

async function upsertFolderRow(
  adapter: DatabaseAdapter,
  r: Extract<CatalogRecord, { itemType: 'folder' }>
): Promise<void> {
  // Folders have no `modified` timestamp in the schema, so we always take
  // the incoming record unconditionally (last write wins via CONFLICT replace).
  await adapter.exec(
    `INSERT INTO folders (id, name, sd_id, parent_id, "order", deleted)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name      = excluded.name,
       sd_id     = excluded.sd_id,
       parent_id = excluded.parent_id,
       "order"   = excluded."order",
       deleted   = excluded.deleted`,
    [r.id, r.name, r.sdKey, r.parentId, r.order, r.deleted ? 1 : 0]
  );
}

async function upsertProjectRows(
  adapter: DatabaseAdapter,
  r: Extract<CatalogRecord, { itemType: 'project' }>
): Promise<void> {
  await adapter.exec(
    `INSERT INTO projects (id, sd_id, name, slug_prefix, description, default_folder_id,
                           deleted, purged, created, modified, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name              = CASE WHEN excluded.modified > projects.modified THEN excluded.name              ELSE projects.name              END,
       sd_id             = CASE WHEN excluded.modified > projects.modified THEN excluded.sd_id             ELSE projects.sd_id             END,
       slug_prefix       = CASE WHEN excluded.modified > projects.modified THEN excluded.slug_prefix       ELSE projects.slug_prefix       END,
       description       = CASE WHEN excluded.modified > projects.modified THEN excluded.description       ELSE projects.description       END,
       default_folder_id = CASE WHEN excluded.modified > projects.modified THEN excluded.default_folder_id ELSE projects.default_folder_id END,
       deleted           = CASE WHEN excluded.modified > projects.modified THEN excluded.deleted           ELSE projects.deleted           END,
       purged            = CASE WHEN excluded.modified > projects.modified THEN excluded.purged            ELSE projects.purged            END,
       created           = CASE WHEN excluded.modified > projects.modified THEN excluded.created           ELSE projects.created           END,
       modified          = CASE WHEN excluded.modified > projects.modified THEN excluded.modified          ELSE projects.modified          END,
       sort_order        = CASE WHEN excluded.modified > projects.modified THEN excluded.sort_order        ELSE projects.sort_order        END`,
    [
      r.id,
      r.sdKey,
      r.name,
      r.slugPrefix,
      r.description ?? null,
      r.defaultFolderId ?? null,
      r.deleted ? 1 : 0,
      r.purged ? 1 : 0,
      r.created,
      r.modified,
      r.sortOrder,
    ]
  );

  // Only replace states/types if our version won the last-write-wins merge
  const current = await adapter.get<{ modified: number }>(
    'SELECT modified FROM projects WHERE id = ?',
    [r.id]
  );
  if (!current || current.modified !== r.modified) return;

  // Replace states and types
  await adapter.exec('DELETE FROM project_states WHERE project_id = ?', [r.id]);
  for (const s of r.states) {
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [s.id, r.id, s.name, s.color, s.isTerminal ? 1 : 0, s.sortOrder]
    );
  }

  await adapter.exec('DELETE FROM project_types WHERE project_id = ?', [r.id]);
  for (const t of r.types) {
    await adapter.exec(
      `INSERT INTO project_types (id, project_id, name, icon, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
      [t.id, r.id, t.name, t.icon ?? null, t.sortOrder]
    );
  }
}
