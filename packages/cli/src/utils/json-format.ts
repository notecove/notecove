/**
 * Human + AI-readable schema descriptions for each CLI command's --json output.
 * Used by --json-format to let callers (e.g. Claude via MCP) discover field
 * names and types before processing real output.
 */

export const TASK_LIST_FORMAT = `Returns: TaskSummary[]

  id                      string   internal task ID
  title                   string
  slug.short              string   short ref e.g. "NOTE-16f" — use this for --project/--parent args
  slug.full               string   canonical ref e.g. "NOTE-16f:d6nwk293rpar5zad9f4f2zf"
  stateName               string   e.g. "To Do", "Doing", "Done"
  stateColor              string   hex color e.g. "#22C55E"
  isTerminal              boolean  true if state is a terminal/completed state
  priority                number   1=urgent 2=high 3=medium 4=low
  typeName                string?  task type e.g. "cli", "desktop", "ios"
  contentPreview          string   first ~200 chars of body text
  parentTaskId            string?  parent task ID if this is a subtask
  childCount              number   number of direct subtasks
  hasUncompletedBlockers  boolean
  blockerCount            number
  projectSlugPrefix       string   e.g. "NOTE"
  folderId                string?
  created                 number   unix ms timestamp
  modified                number   unix ms timestamp

Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).`;

export const TASK_SHOW_FORMAT = `Returns: TaskDetail (single object, richer than list)

  id                string   internal task ID
  title             string
  slug.short        string   short ref e.g. "NOTE-16f"
  slug.full         string   canonical ref e.g. "NOTE-16f:d6nwk293rpar5zad9f4f2zf"
  stateName         string
  stateColor        string   hex color
  priority          number   1=urgent 2=high 3=medium 4=low
  typeName          string?
  contentText       string   full plain-text body (use this for reading content)
  projectName       string
  projectSlugPrefix string
  parentTaskId      string?
  childCount        number
  blockerCount      number
  discoveredFromCount number
  created           number   unix ms timestamp
  modified          number   unix ms timestamp
  parent            TaskSummary?   present if parentTaskId is set
  children          TaskSummary[]  present if childCount > 0
  blockers          TaskSummary[]  present if blockerCount > 0
  discoveredFrom    TaskSummary[]  present if discoveredFromCount > 0
  comments          CommentThread[]

CommentThread:
  id        string   thread ID (use for reply commands)
  content   string
  author    string
  created   number
  replies   CommentThread[]

--format values:
  markdown (default)        markdown text of the task description
  markdown-with-comments    markdown + comment threads appended as a readable block
  text                      plain text
  json                      raw ProseMirror tree`;

export const TASK_CREATE_FORMAT = `Returns: TaskSummary (the newly created task)

  id            string   internal task ID — save this to reference the task
  title         string
  slug.short    string   short ref e.g. "NOTE-16f"
  slug.full     string   canonical ref e.g. "NOTE-16f:d6nwk293rpar5zad9f4f2zf"
  stateName     string
  priority      number?
  typeName      string?
  folderId      string?
  parentTaskId  string?
  created       number   unix ms timestamp`;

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

  id              string   note ID — use this for note show, note edit, etc.
  title           string
  folderId        string
  sdId            string   storage directory ID
  contentPreview  string   first ~200 chars of body
  pinned          boolean
  created         number   unix ms timestamp
  modified        number   unix ms timestamp

Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).`;

export const NOTE_SHOW_FORMAT = `Returns: NoteDetail (single object, richer than list)

  id              string
  title           string
  folderId        string
  sdId            string
  content         string   rendered content (format depends on --format flag)
  contentJson     object   raw ProseMirror structure (only present with --format json)
  pinned          boolean
  created         number   unix ms timestamp
  modified        number   unix ms timestamp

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

export const NOTE_CREATE_FORMAT = `Returns: NoteSummary (the newly created note)

  id        string   note ID — save this to reference the note
  title     string   derived from first heading in content
  folderId  string
  sdId      string
  created   number   unix ms timestamp`;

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
  noteCount   number
  taskCount   number
  childCount  number
  order       number   display sort order`;

export const SEARCH_FORMAT = `Returns: SearchResult[]

  type     "note" | "task"
  id       string   note or task ID
  title    string
  snippet  string   matching excerpt with context
  score    number   relevance score (higher = more relevant)

Note: use note show <id> or task show <slug> to get full content after searching.
Note: Results are capped at 50 by default. Use --limit and --offset to paginate.
      Always paginate when exhaustively processing (e.g. bulk operations, audits).`;

export const PROJECT_LIST_FORMAT = `Returns: ProjectSummary[]

  id               string
  name             string
  slugPrefix       string        e.g. "NOTE" — use this for --project args
  description      string|null   optional project description
  taskCount        number        total tasks
  activeTaskCount  number        non-terminal tasks
  stateCount       number
  typeCount        number
  created          number        unix ms timestamp`;

export const PROJECT_SHOW_FORMAT = `Returns: ProjectDetail (single object)

  id               string
  name             string
  slugPrefix       string
  description      string|null   optional project description
  taskCount        number
  activeTaskCount  number
  states           State[]
  types            TaskType[]
  created          number   unix ms timestamp
  modified         number   unix ms timestamp

State:
  id          string
  name        string   e.g. "To Do", "Doing", "Done"
  color       string   hex color
  isTerminal  boolean

TaskType:
  id    string
  name  string
  icon  string?`;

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
  inlineComments.markTextTip            string    advice on using --mark-text to validate selection and catch off-by-one errors`;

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
  task.stateName            string   e.g. "To Do", "Doing", "Done"
  task.stateColor           string   hex color e.g. "#22C55E"

Notes:
  - Items without a task field are notes; items with a task field are tasks.
  - Use --type notes|tasks|all to filter by source type (default: all).`;
