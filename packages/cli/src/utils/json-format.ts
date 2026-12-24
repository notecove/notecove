/**
 * Human + AI-readable schema descriptions for each CLI command's --json output.
 * Used by --json-format to let callers (e.g. Claude via MCP) discover field
 * names and types before processing real output.
 */

export const TASK_LIST_FORMAT = `Returns: TaskSummary[]

  id                      string   internal task ID
  title                   string
  sdId                    string   storage directory ID
  folderId                string | null
  created                 number   unix ms timestamp
  modified                number   unix ms timestamp
  deleted                 boolean
  pinned                  boolean
  projectId               string
  stateId                 string
  priority                number   1=urgent 2=high 3=medium 4=low
  typeId                  string | null
  typeIds                 string[]  multiple type IDs (platform + concern); empty when untyped
  parentTaskId            string | null   parent task ID if this is a subtask
  position                string | null   fractional-index position for Kanban ordering
  listPosition            string | null   fractional-index position for list view ordering
  folderListPosition      string | null   fractional-index position for unified folder sort
  assigneeId              string | null
  contentPreview          string   first ~200 chars of body text
  slug.short              string   short ref e.g. "NOTE-16f" — use this for --project/--parent args
  slug.full               string   canonical ref e.g. "NOTE-16f:d6nwk293rpar5zad9f4f2zf"
  slug.uniquePrefix       string   the adaptive-length unique portion e.g. "16f" (rarely needed directly)
  slug.rest               string   the remainder after the unique prefix e.g. "d6nwk293rpar5zad9f4f2zf"
  stateName               string   e.g. "To Do", "Doing", "Done"
  stateColor              string   hex color e.g. "#22C55E"
  isTerminal              boolean  true if state is a terminal/completed state
  typeNames               string[]  task type names e.g. ["cli", "desktop"]
  childCount              number   number of direct subtasks
  hasGrandchildren        boolean
  hasGreatGrandchildren   boolean
  hasUncompletedBlockers  boolean
  blockerCount            number
  discoveredFromCount     number
  commentCount            number
  projectSlugPrefix       string   e.g. "NOTE"
  state                   { id, name, color, isTerminal }   same values as stateId/stateName/stateColor/isTerminal, in object form

Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).

Note: Run with --json-schema for a machine-checkable JSON Schema document generated
      from the same zod schema that validates the real --json output at runtime.`;

export const TASK_SHOW_FORMAT = `Returns: TaskDetail (all TaskSummary fields from task list --json-format, plus:)

  description       string?  body text in the requested --format (omitted when contentJson is present)
  contentJson       unknown  raw ProseMirror doc tree; present when --json is used (always requests format=json)
  parent            TaskSummary?   present if parentTaskId is set (no description/contentJson)
  children          TaskSummary[]  present if childCount > 0 (no description/contentJson)
  blockers          TaskSummary[]  present if blockerCount > 0 (no description/contentJson)
  discoveredFrom    TaskSummary[]  present if discoveredFromCount > 0 (no description/contentJson)
  comments          CommentThread[]  always present (empty array if none)

CommentThread:
  id            string   thread ID (use for reply commands)
  noteId        string   task/note ID this thread is attached to
  originalText  string   the text the comment was anchored to
  authorId      string
  authorName    string
  authorHandle  string
  content       string   comment text as markdown (rich comments are rendered to markdown; legacy plain text as-is)
  contentJson   string | null   opt-in via \`task comments list --fields contentJson\` (not in default output):
                                the ProseMirror doc as a JSON string; null for legacy plain-text comments
  created       number
  modified      number
  resolved      boolean
  resolvedBy    string | null
  resolvedAt    number | null
  replies       CommentReply[]

CommentReply:
  id            string
  threadId      string
  authorId      string
  authorName    string
  authorHandle  string
  content       string   reply text as markdown
  contentJson   string | null   opt-in via --fields contentJson (see CommentThread)
  created       number
  modified      number

--format values:
  markdown (default)        markdown text of the task description
  markdown-with-comments    markdown + comment threads appended as a readable block
  text                      plain text
  json                      raw ProseMirror tree`;

export const TASK_CREATE_FORMAT = `Returns: TaskSummary (the newly created task)

Same fields as task list --json-format (id, slug, stateName/stateColor, priority,
typeIds/typeNames, folderId, parentTaskId, created, etc.) — see task list --json-format
for the full field list.`;

export const TASK_CHANGE_FORMAT = `## Single-task mode (notecove task change <slug> [options])

Returns: TaskSummary (the updated task)

Same fields as task create --json-format output.

## Batch mode (notecove task change --batch <file.json> [--json])

### Input: JSON array of BatchOperation objects (written to file, passed via --batch)

Each item:
  slug          string    required — task slug or full ID (e.g. "NOTE-abc" or "NOTE-abc:fullid")
  state         string?   new state name (e.g. "Done", "Doing")
  parent        string?   parent task slug, or null to clear parent
  title         string?   new title
  priority      number?   new priority (1=urgent 2=high 3=medium 4=low)
  type          string?   new type name (e.g. "cli", "ios"), or null to clear
  block         string[]? slugs of tasks to add as blockers
  unblock       string[]? slugs of blockers to remove
  discoveredFrom string?  slug of task this was discovered from

Note: content and move-to-project are not supported in batch mode (use single-task mode).

Example input file:
[
  { "slug": "NOTE-abc", "state": "Done" },
  { "slug": "NOTE-xyz", "parent": "NOTE-def", "priority": 2 },
  { "slug": "NOTE-123", "parent": null },
  { "slug": "NOTE-456", "block": ["NOTE-789"], "discoveredFrom": "NOTE-000" }
]

### Output (with --json):

{
  results: BatchResult[]
  summary: { total: number, succeeded: number, failed: number }
}

BatchResult:
  slug      string    the input slug for this operation
  success   boolean
  task      TaskSummary?   present on success (same fields as task create --json-format)
  error     string?        present on failure
  warnings  string[]?      optional warnings (e.g. "Already a blocker")

Partial-apply semantics: operations continue even if earlier ones fail.
Exit code 1 if any operations failed, 0 if all succeeded.`;

export const NOTE_LIST_FORMAT = `Returns: NoteSummary[]

Default fields (contentText is deliberately omitted — use --fields to opt in,
or note show <id> to load full content):

  id                  string   note ID — use this for note show, note edit, etc.
  title               string
  folderId            string
  sdId                string   storage directory ID
  contentPreview      string   first ~200 chars of body
  pinned              boolean
  deleted             boolean
  created             number   unix ms timestamp
  modified            number   unix ms timestamp
  listPosition        string|null   fractional index for manual ordering
  folderListPosition  string|null   fractional index for unified folder manual sort

--fields <list>: comma-separated field names to return instead of the default
set. The only field not in the default set that can be requested is
contentText (full plain-text body). headingsJson is never returned here —
use note show <id>/headings for a clean, parsed heading list.

Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).`;

export const NOTE_SHOW_FORMAT = `Returns: NoteDetail (single object, richer than list)

  id                  string
  title               string
  folderId            string
  sdId                string
  contentPreview      string   first ~200 chars of body
  contentText         string   full plain-text body
  content             string   rendered content (format depends on --format flag); not present when
                                --json is used, since --json always requests --format json internally
  contentJson         object   raw ProseMirror structure — always present with --json
  pinned              boolean
  deleted             boolean
  listPosition        string | null   fractional index for manual ordering
  folderListPosition  string | null   fractional index for unified folder manual sort
  created             number   unix ms timestamp
  modified            number   unix ms timestamp
  historicalAt        number   unix ms timestamp; only present when --timestamp or --tag is used

Note: headingsJson is never returned here (an internal DB cache field) —
      use note show <id>/headings for a clean, parsed heading list.

--format values:
  markdown (default)        markdown text
  markdown-with-comments    markdown + comment threads appended as a readable block;
                            use this when you need both content and reviews in one call
  text                      plain text
  json                      raw ProseMirror tree (use --json flag instead for full object)

When using --format markdown-with-comments, the content field contains:
  1. The note's markdown body
  2. A separator and "## Comments" section with each thread:
     **Thread <id>** [Resolved?] (line N, chars S–E: "anchored text")
     - AuthorName: comment text
       - ReplyAuthor: reply text`;

export const NOTE_CREATE_FORMAT = `Returns: NoteCache (the newly created note)

  id                  string
  title               string
  folderId            string
  sdId                string
  contentPreview      string   first ~200 chars of body
  contentText         string   full plain-text body
  pinned              boolean
  deleted             boolean
  listPosition        string | null   fractional index for manual ordering
  folderListPosition  string | null   fractional index for unified folder manual sort
  headingsJson        string | null   JSON-serialized heading info for autocomplete
  created             number   unix ms timestamp
  modified            number   unix ms timestamp

Note: content, contentJson, and historicalAt are note show-specific and are NOT
      present on the create response.`;

export const NOTE_HEADINGS_FORMAT = `Returns: { headings: Heading[] }

  headings[].id     string   heading ID in h_XXXXXXXX format (8 alphanumeric chars)
  headings[].text   string   heading text (plain text, no markdown)
  headings[].level  number   heading level (1–6)

Note: headings are populated when the desktop editor opens the note.
      If the note has never been opened, headings will be an empty array.
      Use these IDs to construct same-note heading links: [[#h_XXXXXXXX|display text]]`;

export const FOLDER_LIST_FORMAT = `Returns: Folder[] (flat list across all storage directories)

  id          string   folder ID — use this for --folder args in note/task commands
  name        string   folder name (leaf only)
  path        string   full path e.g. "Claude/my-feature"
  parentId    string?  parent folder ID, null if root
  sdId        string   storage directory ID
  deleted     boolean
  noteCount   number
  taskCount   number
  childCount  number
  order       number   display sort order`;

export const SEARCH_FORMAT = `Returns: SearchResult[] (default path) or SearchAdvancedResult[] (when any
advanced flag is used: --semantic, --tag, --state, --project, --sort, etc. —
see --json-schema, which prints the exact schema for whichever path applies).

Default path — SearchResult[]:
  type      "note" | "task"
  id        string   note or task ID
  title     string
  snippet   string   matching excerpt with context
  folderId  string | null   folder ID, or null if not filed in a folder
  modified  number   last modified time (unix ms)
  sdId      string   storage directory ID
  slug      object   task results only: { full, short, uniquePrefix, rest }

Advanced path — SearchAdvancedResult[]:
  Note results: same shape as the default path's SearchResult (see above).
  Task results: the full TaskSummary shape (same as task list/task show --json:
    stateName, isTerminal (boolean), typeNames (array), projectId, priority,
    childCount, slug, etc.) plus type: "task".

Note: use note show <id> or task show <slug> to get full content after searching.
Note: for task results, slug.full (e.g. "NOTE-16f:d6nwk293...") already embeds the
      project prefix and can be passed directly to task show/etc. without --project.
Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).`;

export const PROJECT_LIST_FORMAT = `Returns: Project[]

  id                string
  name              string
  slugPrefix        string          e.g. "NOTE" — use this for --project args
  sdId              string          storage directory ID
  description       string|null     optional project description
  defaultFolderId   string|null     default folder for new tasks in this project
  deleted           boolean
  taskCount         number          total tasks (including deleted)
  activeTaskCount   number          non-terminal tasks
  stateCount        number
  typeCount         number
  fieldVisibility   object          per-project task-card field visibility; keys: slug,
                                    typeBadge, tags, folderPath, priority, modifiedTime,
                                    relationships, discussion, assignee (all boolean)
  created           number          unix ms timestamp
  modified          number          unix ms timestamp`;

const KANBAN_COLUMN_SORT = `ColumnSort (a column with no sort keeps its manual card order):
  criteria  Criterion[]  1-2 entries, most significant first

Criterion:
  key        string    "priority" | "created" | "modified" | "type" | "tag"
  direction  string    "asc" | "desc" (the stored value; priority "asc" puts priority 1, the
                       highest, first; created/modified "asc" is oldest first; type "asc"
                       follows the project's type list order; tag "asc" is smallest first)
  tagPrefix  string?   key "tag" only, required: tags starting with this (with or without #)
  tagMode    string?   key "tag" only: "numeric" (default), "natural" or "lexical"

Cards missing a value (no priority, no type, no matching tag) always sort last. Ties fall back
to last modified, newest first. Each key may appear once. Example:
{ "criteria": [ { "key": "priority", "direction": "asc" },
                { "key": "tag", "direction": "desc", "tagPrefix": "#pr-", "tagMode": "numeric" } ] }`;

const KANBAN_COLUMN_FILTER = `KanbanColumnFilter (all keys optional; every present key must match):
  stateIds      string[]   task state is one of these (OR)
  typeIds       string[]   task type is one of these (OR); "__no_type__" = untyped
  tagIds        string[]   task has ALL of these hashtags (AND)
  priorities    number[]   task priority is one of these, 1 (highest) to 5 (OR)
  blockerFilter string[]   "none" | "all-completed" | "has-uncompleted" (OR)
  isTerminal    boolean    task is in a terminal state (true) or not (false)
  depths        string[]   "root" | "leaf" | "parent" | "has-parent" |
                           "has-grandchildren" | "has-great-grandchildren" (OR)
  createdAfter       number   unix ms: task's created timestamp >= this
  createdBefore      number   unix ms: task's created timestamp < this
  modifiedAfter      number   unix ms: task's modified timestamp >= this
  modifiedBefore     number   unix ms: task's modified timestamp < this
  createdWithinDays  number   non-negative integer: created within the last N days (rolling
                              window, recomputed at read time), e.g. --filter-created-within-days
  modifiedWithinDays number   non-negative integer: modified within the last N days (rolling
                              window), e.g. --filter-modified-within-days
  Unknown keys written by newer apps are preserved but not interpreted here.`;

const BOARD_SHAPE = `Board:
  id         string
  name       string
  boardType  string   "state-based" (one column per chosen state) or "custom" (filter-driven)
  columns    Column[] in display order

Column:
  id       string   state-based: equals stateId; custom: generated by the app
  name     string
  stateId  string?  state-based columns only
  filter   string?  custom columns only: a JSON-encoded string (parse it) holding a
                    KanbanColumnFilter; absent or "{}" matches every task
  sort     string?  JSON-encoded string (parse it) holding a ColumnSort; absent = manual order
  color    string?  hex color
  order    number   display order`;

const BOARD_SCHEMA = `${BOARD_SHAPE}

${KANBAN_COLUMN_FILTER}

${KANBAN_COLUMN_SORT}`;

export const PROJECT_SHOW_FORMAT = `Returns: Project & { states: State[]; types: TaskType[]; boards: Board[] }

  id                string
  name              string
  slugPrefix        string
  sdId              string          storage directory ID
  description       string|null     optional project description
  defaultFolderId   string|null     default folder for new tasks in this project
  deleted           boolean
  taskCount         number
  activeTaskCount   number
  stateCount        number
  typeCount         number
  fieldVisibility   object          per-project task-card field visibility; keys: slug,
                                    typeBadge, tags, folderPath, priority, modifiedTime,
                                    relationships, discussion, assignee (all boolean)
  states            State[]
  types             TaskType[]
  boards            Board[]         Kanban boards (state-based and custom)
  created           number   unix ms timestamp
  modified          number   unix ms timestamp

State:
  id          string
  name        string   e.g. "To Do", "Doing", "Done"
  color       string   hex color
  isTerminal  boolean
  order       number   display order

TaskType:
  id     string
  name   string
  icon   string?
  order  number   display order

${BOARD_SCHEMA}`;

export const PROJECT_CHANGE_FORMAT = `Returns (fields present depend on the operation):

  success          boolean
  board            Board       board after add/update board and column operations
                               (includes the app-generated ids; see "project show --json-format")
  column           Column      the column added or updated by a column operation
  warnings         string[]    non-fatal notes, e.g. unknown filter keys saved as-is
  project          object      updated project, after a project settings change
  fieldVisibility  object      resulting per-project field visibility (all boolean), after
                               a field visibility change`;

export const SD_LIST_FORMAT = `Returns: StorageDirectory[]

  id    string   SD ID — use this for --sd args
  name  string
  path  string   filesystem path to the storage directory`;

export const AGENT_INSTRUCTIONS_FORMAT = `Returns: AgentInstructionsData

  linkSyntax.taskLink        string    canonical task link format e.g. [[T:longid|text]]
  linkSyntax.noteLink        string    canonical note link format e.g. [[longid|text]]
  linkSyntax.headingLink     string    heading link format e.g. [[longid#heading-id|text]]
  linkSyntax.folderLink      string    folder link format e.g. [[F:longid|folder path]]
  linkSyntax.derivingLongId  string    how to extract longid from --json .id field
  linkSyntax.examples        string[]  concrete link examples

  jsonDiscovery.description  string    explanation of --json-format flag
  jsonDiscovery.examples     string[]  list of commands with --json-format

  mcpSetup.description       string    explanation of MCP configuration
  mcpSetup.command           string    CLI command to get Claude Desktop config snippet

  stdinInput.description         string    explanation of --content-file - stdin convention
  stdinInput.supportedCommands   string[]  commands that accept --content-file -
  stdinInput.examples            string[]  example pipeline invocations
  stdinInput.heredocHint         string    tip encouraging heredoc syntax to avoid mktemp/write/rm cycle

  pagination.callout                                    string    advice on checking result count and paginating
  pagination.commandsWithLimits                         Array     commands with default limits
  pagination.commandsWithLimits[].command               string    command name (e.g. "note list")
  pagination.commandsWithLimits[].defaultLimit          number    default result limit (e.g. 50)
  pagination.noLimitCommands                            string[]  commands with no limit (return all records)

  noteFormats.markdownWithComments   string    explanation of --format markdown-with-comments (content + comments in one call)

  inlineComments.lineCountingWorkflow   string    how to use note show --format text to get 1-indexed line numbers for --mark-* flags
  inlineComments.flags                  Array     descriptions of all four --mark-* flags
  inlineComments.flags[].flag           string    flag name and argument (e.g. "--mark-line <n>")
  inlineComments.flags[].description    string    what the flag does
  inlineComments.markTextTip            string    advice on using --mark-text to validate selection and catch off-by-one errors

  diffEditing.description     string    explanation of note edit --diff / --diff-file
  diffEditing.mcpFlag         string    --diff usage note (MCP-safe, inline string)
  diffEditing.shellFlag       string    --diff-file usage note (shell/piping; NOT usable via MCP with -)
  diffEditing.mcpExample      string    example MCP tool call using --diff
  diffEditing.shellExample    string    example shell pipeline using --diff-file -
  diffEditing.errorHint       string    what to do when a diff fails to apply (context mismatch)

  headingLinkWorkflow.description   string    explanation of the h_XXXXXXXX heading ID workflow
  headingLinkWorkflow.steps         string[]  the 4-step workflow to create and link headings
  headingLinkWorkflow.example       string    example note headings --json output and resulting link syntax
  headingLinkWorkflow.caveat        string    what an empty headings array means and how to fix it

  attachmentInsertion.overview                           string    3-step attachment embedding workflow overview
  attachmentInsertion.markdownInsertion.description       string    explanation of the markdown (image) insertion path
  attachmentInsertion.markdownInsertion.steps             string[]  steps for embedding an image via markdown
  attachmentInsertion.markdownInsertion.example           string    example markdownRef usage
  attachmentInsertion.nodeInsertion.description           string    explanation of the JSON/ProseMirror node insertion path (PDFs, videos, files)
  attachmentInsertion.nodeInsertion.steps                 string[]  steps for embedding a non-image attachment via JSON
  attachmentInsertion.nodeInsertion.nodeSchemas           Array     ProseMirror node schemas for each attachment type
  attachmentInsertion.nodeInsertion.nodeSchemas[].type    string    node type, e.g. "notecovePdf", "notecoveVideo", "notecoveFile", "notecoveImage"
  attachmentInsertion.nodeInsertion.nodeSchemas[].attrs   string    example attrs object for that node type
  attachmentInsertion.nodeInsertion.nodeSchemas[].note    string?   caveat for that node type, if any
  attachmentInsertion.nodeInsertion.imageIdFormat         string    notes_<noteId>_<attachmentId> / tasks_<taskId>_<attachmentId> format for notecoveImage
  attachmentInsertion.nodeInsertion.example               string    example of appending an attachment node to doc.content[]
  attachmentInsertion.taskEquivalent                      string    explanation that the same workflow applies to tasks`;

export const TASK_INBOUND_LINKS_FORMAT = `Returns: { backlinks: BacklinkItem[] }

  backlinks                 array    items that contain a link pointing to this task

Each BacklinkItem:
  id                        string   internal note/task ID of the linking item
  title                     string   title of the linking item
  sdId                      string   storage directory ID
  folderId                  string?  folder ID (null if not in a folder)
  created                   number   unix ms timestamp
  modified                  number   unix ms timestamp
  deleted                   boolean
  pinned                    boolean
  contentPreview            string   first ~200 chars of body text
  contentText               string   full plain-text body
  task                      object?  present only if the linking item is a task
  task.projectSlugPrefix    string   e.g. "NOTE", "WORK"
  task.slug                 string   short task slug, e.g. "WORK-abc"
  task.stateName            string   e.g. "To Do", "Doing", "Done"
  task.stateColor           string   hex color e.g. "#22C55E"

Notes:
  - Items without a task field are notes; items with a task field are tasks.
  - Use --type notes|tasks|all to filter by source type (default: all).`;

export const BOARD_LIST_FORMAT = `Returns: Board[]  (with --json; same objects as "project show --json" boards)

${BOARD_SCHEMA}`;

export const BOARD_SHOW_FORMAT = `Returns: Board  (with --json)

${BOARD_SCHEMA}`;

const BOARD_COLUMNS_INPUT = `### Input: --columns-file <file.json> — a JSON array of ColumnInput objects

ColumnInput:
  name     string   required
  stateId  string?  state-based boards: REQUIRED, an existing state id of the project
                    (see "project show --json"); rejected on custom boards
  filter   object?  custom boards only: a KanbanColumnFilter OBJECT (not a string; rejected
                    on state-based boards). Omit, or {}, to match every task.
  sort     object?  a ColumnSort OBJECT (or JSON string); works on both board types. Omit to
                    leave the column in manual order (a --columns-file replacement clears the
                    sort of a kept column that omits it).
  color    string?  hex color
  order    number?  display order (defaults to array position)
  id       string?  IGNORED unless it matches an existing column id of the board being
                    changed (keeps that column's identity). New ids are always generated
                    by the app; the CLI never chooses them.

Example (custom board):
[
  { "name": "Urgent bugs", "filter": { "priorities": [1, 2], "isTerminal": false } },
  { "name": "Blocked", "color": "#EF4444", "filter": { "blockerFilter": ["has-uncompleted"] } },
  { "name": "Everything else" }
]

Example (state-based board; typically omit --columns-file to get one column per state):
[ { "name": "Backlog", "stateId": "<state id>" }, { "name": "Doing", "stateId": "<state id>" } ]

${KANBAN_COLUMN_FILTER}

${KANBAN_COLUMN_SORT}`;

const BOARD_WRITE_OUTPUT = `### Output (with --json):

  success   boolean
  board     Board      the board after the change, including app-generated ids
  warnings  string[]?  non-fatal notes, e.g. unknown filter keys saved as-is
  column    Column?    column ops only: the column added or updated

${BOARD_SHAPE}`;

export const BOARD_CREATE_FORMAT = `## notecove project board create <slug-prefix> --name <name> [--type state-based|custom] [--columns-file <file>]

--type defaults to state-based. A state-based board without --columns-file gets one column
per project state. A custom board without --columns-file starts empty.

${BOARD_COLUMNS_INPUT}

${BOARD_WRITE_OUTPUT}`;

export const BOARD_DUPLICATE_FORMAT = `## notecove project board duplicate <slug-prefix> <board-id> [--name <name>]

Duplicates a board within the same project: same type and columns (minus ids — the app
generates fresh ones, same as "project board create"), named "Copy of {source name}" unless
--name overrides it. The source board is left untouched.

Same-project only: there is no target-project option. Cross-project duplication would need to
remap state/type ids and is out of scope for now.

${BOARD_WRITE_OUTPUT}`;

export const BOARD_CHANGE_FORMAT = `## notecove project board change <slug-prefix> <board-id> [options]

Exactly one kind of change per call:
  board-level:  --name <n> | --columns-file <file> [--type <t>]
  column-level: --add-column <name> | --update-column <id> | --remove-column <id>
                with --column-name --color --state-id --order --clear-filter and the
                filter flags (--filter-state --filter-type --filter-tag --filter-priority
                --filter-blocker --filter-terminal/--no-filter-terminal --filter-depth
                --filter-created-within-days --filter-modified-within-days
                --filter-json). Flags win over --filter-json per key.
                and the sort flags: --sort key[:asc|desc] (repeat for a second key, max 2),
                --sort-tag-prefix, --sort-tag-mode, --clear-sort.

--columns-file REPLACES the board's whole column set. Changing --type requires it.
Column ids come from "project board show <slug> <board-id> --json".
--update-column --clear-filter makes the column match every task again.
--update-column --clear-sort returns the column to manual order. Sort flags apply to both
board types; priority asc means priority 1 (highest) first.

${BOARD_COLUMNS_INPUT}

${BOARD_WRITE_OUTPUT}`;
