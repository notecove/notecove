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
  modified                number   unix ms timestamp`;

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
  replies   CommentThread[]`;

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

export const TASK_CHANGE_FORMAT = `Returns: TaskSummary (the updated task)

Same fields as task create --json-format output.`;

export const NOTE_LIST_FORMAT = `Returns: NoteSummary[]

  id              string   note ID — use this for note show, note edit, etc.
  title           string
  folderId        string
  sdId            string   storage directory ID
  contentPreview  string   first ~200 chars of body
  pinned          boolean
  created         number   unix ms timestamp
  modified        number   unix ms timestamp`;

export const NOTE_SHOW_FORMAT = `Returns: NoteDetail (single object, richer than list)

  id              string
  title           string
  folderId        string
  sdId            string
  contentText     string   full plain-text body (use this for reading content)
  contentJson     object   raw ProseMirror structure (only present with --format json)
  pinned          boolean
  created         number   unix ms timestamp
  modified        number   unix ms timestamp
  comments        CommentThread[]   comments attached to the note

CommentThread:
  id        string   thread ID (use for reply commands)
  content   string
  author    string
  created   number
  replies   CommentThread[]`;

export const NOTE_CREATE_FORMAT = `Returns: NoteSummary (the newly created note)

  id        string   note ID — save this to reference the note
  title     string   derived from first heading in content
  folderId  string
  sdId      string
  created   number   unix ms timestamp`;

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

Note: use note show <id> or task show <slug> to get full content after searching.`;

export const PROJECT_LIST_FORMAT = `Returns: ProjectSummary[]

  id               string
  name             string
  slugPrefix       string   e.g. "NOTE" — use this for --project args
  taskCount        number   total tasks
  activeTaskCount  number   non-terminal tasks
  stateCount       number
  typeCount        number
  created          number   unix ms timestamp`;

export const PROJECT_SHOW_FORMAT = `Returns: ProjectDetail (single object)

  id               string
  name             string
  slugPrefix       string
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
  linkSyntax.derivingLongId  string    how to extract longid from --json .id field
  linkSyntax.examples        string[]  concrete link examples

  jsonDiscovery.description  string    explanation of --json-format flag
  jsonDiscovery.examples     string[]  list of commands with --json-format

  mcpSetup.description       string    explanation of MCP configuration
  mcpSetup.command           string    CLI command to get Claude Desktop config snippet`;
