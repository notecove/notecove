# Phase 3 Implementation Patterns Reference

This document captures the patterns discovered during codebase exploration for Phase 3 implementation.

---

## Backend Patterns

### IPC Handler Pattern

**Location:** `packages/desktop/src/main/ipc/handlers/`

**File structure:**

```
handlers/
├── index.ts              # IPCHandlers class coordinates all
├── note-handlers.ts      # Example handler module
├── folder-handlers.ts    # Another example
└── types.ts              # HandlerContext interface
```

**Handler module pattern:**

```typescript
// Register handlers
export function registerTaskHandlers(ctx: HandlerContext): void {
  ipcMain.handle('task:create', handleCreateTask(ctx));
  ipcMain.handle('task:update', handleUpdateTask(ctx));
  // ...
}

// Cleanup
export function unregisterTaskHandlers(): void {
  ipcMain.removeHandler('task:create');
  ipcMain.removeHandler('task:update');
  // ...
}

// Handler factory - returns async function
function handleCreateTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, ...args): Promise<ReturnType> => {
    const { database, crdtManager, broadcastToAll } = ctx;

    // 1. Validate input
    // 2. Update CRDT (if applicable)
    // 3. Update SQLite cache via database.*
    // 4. Broadcast to all windows
    broadcastToAll('task:created', { ... });

    return result;
  };
}
```

**HandlerContext contains:**

- `database: Database` - SqliteDatabase instance
- `crdtManager: CRDTManager` - CRDT document manager
- `configManager: ConfigManager`
- `broadcastToAll: (channel: string, ...args) => void`

**Dual-write pattern:** Always update both CRDT and SQLite database to keep in sync.

### Database Repository Pattern

**Location:** `packages/desktop/src/main/database/`

**Repository structure:**

```typescript
export class TaskRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async createTask(input: CreateTaskInput): Promise<TaskCache> { ... }
  async getTask(taskId: UUID): Promise<TaskCache | null> { ... }
  // ... other methods
}
```

**SqliteDatabase delegates to repositories:**

```typescript
// In database.ts
class SqliteDatabase {
  private taskRepository: TaskRepository;

  constructor(adapter: DatabaseAdapter) {
    this.taskRepository = new TaskRepository(adapter);
  }

  // Delegate methods
  async createTask(input) {
    return this.taskRepository.createTask(input);
  }
}
```

**Exports from index.ts:**

```typescript
export { BetterSqliteAdapter } from './adapter';
export { SqliteDatabase } from './database';
export { TaskRepository } from './task-repository';
export { ProjectRepository } from './project-repository';
```

### FolderRepository

**Location:** `packages/desktop/src/main/database/folder-repository.ts`

**Soft-delete pattern:** Uses `deleted` column, not hard deletes

```typescript
// Soft delete via upsert
await database.upsertFolder({ ...folder, deleted: true });
```

**Queries filter deleted:** `WHERE deleted = 0`

---

## Frontend Patterns

### Styling: MUI v5 + sx prop

**DO use:**

```tsx
<Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
  <Typography variant="h6">Title</Typography>
</Box>
```

**Theme access:**

```tsx
const theme = useTheme();
<Box sx={{ backgroundColor: theme.palette.divider }} />;
```

**Conditional styling:**

```tsx
sx={{
  backgroundColor: isSelected ? 'primary.light' : 'transparent',
  '&:hover': { backgroundColor: 'action.hover' }
}}
```

### Component Structure

**File organization:**

```
ComponentName/
├── ComponentName.tsx     # Main component
├── index.ts              # Export barrel (optional)
└── __tests__/
    └── ComponentName.test.tsx
```

**Component pattern:**

```tsx
export interface TaskCardProps {
  task: TaskCache;
  selected?: boolean;
  onClick?: () => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  selected,
  onClick,
}) => {
  return (
    <Box
      sx={{ ... }}
      onClick={onClick}
      data-testid={`task-card-${task.id}`}
    >
      {/* content */}
    </Box>
  );
};
```

### Data Fetching Pattern

**NO query libraries** - use direct IPC + useState/useEffect:

```tsx
const [tasks, setTasks] = useState<TaskCache[]>([]);
const [loading, setLoading] = useState(true);

useEffect(() => {
  const load = async () => {
    try {
      setLoading(true);
      const result = await window.electronAPI.task.list(projectId);
      setTasks(result);
    } catch (error) {
      console.error('Failed to load tasks:', error);
    } finally {
      setLoading(false);
    }
  };
  void load();
}, [projectId]);

// Subscribe to real-time updates
useEffect(() => {
  const unsubscribe = window.electronAPI.task.onCreated((data) => {
    setTasks((prev) => [...prev, data.task]);
  });
  return () => unsubscribe();
}, []);
```

### Preload API Pattern

**Location:** `packages/desktop/src/preload/api/`

**Structure:**

```typescript
// task-api.ts
export const taskApi = {
  list: (projectId: string) => ipcRenderer.invoke('task:list', projectId),
  create: (input: CreateTaskInput) => ipcRenderer.invoke('task:create', input),
  update: (taskId: string, input: UpdateTaskInput) =>
    ipcRenderer.invoke('task:update', taskId, input),
  // Event listeners
  onCreated: (callback: (data: { task: TaskCache }) => void) => {
    const handler = (_event: IpcRendererEvent, data: { task: TaskCache }) => callback(data);
    ipcRenderer.on('task:created', handler);
    return () => ipcRenderer.off('task:created', handler);
  },
};
```

**Expose in preload/index.ts:**

```typescript
contextBridge.exposeInMainWorld('electronAPI', {
  // ... existing
  task: taskApi,
  project: projectApi,
});
```

### NotesListPanel Reference

**Location:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx`

**Key features to replicate for TasksListPanel:**

- Header with title, count, create button, search
- Multi-select with badge
- Context menu for operations
- Drag-and-drop support
- Real-time updates via IPC events
- Sort: pinned first, then by modified date

### Settings Panel Reference

**Location:** `packages/desktop/src/renderer/src/components/Settings/`

**Main file:** `SettingsDialog.tsx`

**Tab-based structure:**

```tsx
<Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
  <Tabs value={tabValue} onChange={handleTabChange}>
    <Tab label="General" />
    <Tab label="Projects" /> {/* NEW */}
    {/* ... */}
  </Tabs>
  <Box sx={{ p: 2 }}>
    {tabValue === 0 && <GeneralSettings />}
    {tabValue === 1 && <ProjectsSettings />} {/* NEW */}
  </Box>
</Dialog>
```

---

## MUI Components Commonly Used

- `Box` - Layout wrapper
- `Typography` - Text
- `Button`, `IconButton` - Buttons
- `TextField` - Input
- `Select`, `MenuItem` - Dropdowns
- `Dialog`, `DialogTitle`, `DialogContent`, `DialogActions` - Modals
- `List`, `ListItem`, `ListItemText` - Lists
- `Divider` - Separators
- `Tooltip` - Hover text
- `Chip` - Badges/tags
- `FormControlLabel`, `Switch`, `Checkbox` - Form controls

**Icons:** `@mui/icons-material`

```tsx
import AddIcon from '@mui/icons-material/Add';
<IconButton>
  <AddIcon />
</IconButton>;
```

---

## File Locations Quick Reference

| What           | Where                                                          |
| -------------- | -------------------------------------------------------------- |
| IPC Handlers   | `packages/desktop/src/main/ipc/handlers/`                      |
| Database       | `packages/desktop/src/main/database/`                          |
| Preload API    | `packages/desktop/src/preload/api/`                            |
| Components     | `packages/desktop/src/renderer/src/components/`                |
| Hooks          | `packages/desktop/src/renderer/src/hooks/`                     |
| Contexts       | `packages/desktop/src/renderer/src/contexts/`                  |
| Theme          | `packages/desktop/src/renderer/src/theme.ts`                   |
| Settings       | `packages/desktop/src/renderer/src/components/Settings/`       |
| NotesListPanel | `packages/desktop/src/renderer/src/components/NotesListPanel/` |
