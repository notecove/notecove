# Phase 9: CLI Document Access - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 5](./PLAN-PHASE-5.md), [Phase 6](./PLAN-PHASE-6.md)

---

## Overview

This phase extends CLI capabilities to manage notes and folders:

- Folder access control in desktop app
- CLI commands for note CRUD
- CLI commands for folder management
- Access validation on every request

---

## 9.1: Folder Access Control

### 9.1.1: Extend CLI Authorization Settings

File: `packages/desktop/src/main/services/cli-auth.ts`

Update the CLI authorization to include folder access:

```typescript
export interface CLIAuthorization {
  id: string;
  projectPath: string; // Path to directory containing .notecove
  profileId: string;
  projectSlugPrefix: string;
  sharedSecret: string;
  createdAt: number;
  lastUsedAt: number;

  // Folder access control
  folderAccess: FolderAccessConfig;
}

export interface FolderAccessConfig {
  mode: 'all' | 'allowlist';
  allowedFolderIds: string[]; // Only used when mode === 'allowlist'
  inheritSubfolders: boolean; // Include subfolders of allowed folders
}

export const DEFAULT_FOLDER_ACCESS: FolderAccessConfig = {
  mode: 'allowlist',
  allowedFolderIds: [],
  inheritSubfolders: true,
};
```

- [ ] 🟥 Define FolderAccessConfig interface
- [ ] 🟥 Add folderAccess to CLIAuthorization
- [ ] 🟥 Define DEFAULT_FOLDER_ACCESS
- [ ] 🟥 Update plan docs

### 9.1.2: Folder Access Validation

File: `packages/desktop/src/main/services/cli-access-validator.ts`

```typescript
import { CLIAuthorization, FolderAccessConfig } from './cli-auth';
import { FolderRepository } from '@notecove/shared';

export class CLIAccessValidator {
  private folderRepo: FolderRepository;

  constructor(folderRepo: FolderRepository) {
    this.folderRepo = folderRepo;
  }

  /**
   * Check if CLI has access to a specific folder
   */
  canAccessFolder(auth: CLIAuthorization, folderId: string): boolean {
    const { folderAccess } = auth;

    if (folderAccess.mode === 'all') {
      return true;
    }

    // Check direct access
    if (folderAccess.allowedFolderIds.includes(folderId)) {
      return true;
    }

    // Check subfolder access
    if (folderAccess.inheritSubfolders) {
      const ancestors = this.folderRepo.getAncestorIds(folderId);
      return ancestors.some((id) => folderAccess.allowedFolderIds.includes(id));
    }

    return false;
  }

  /**
   * Check if CLI can access a specific note
   */
  canAccessNote(auth: CLIAuthorization, noteId: string): boolean {
    const note = this.noteRepo.getNote(noteId);
    if (!note) return false;
    return this.canAccessFolder(auth, note.folderId);
  }

  /**
   * Get all accessible folder IDs for a CLI authorization
   */
  getAccessibleFolderIds(auth: CLIAuthorization): string[] {
    const { folderAccess } = auth;

    if (folderAccess.mode === 'all') {
      return this.folderRepo.getAllFolderIds();
    }

    const accessible = new Set<string>(folderAccess.allowedFolderIds);

    if (folderAccess.inheritSubfolders) {
      for (const folderId of folderAccess.allowedFolderIds) {
        const descendants = this.folderRepo.getDescendantIds(folderId);
        descendants.forEach((id) => accessible.add(id));
      }
    }

    return Array.from(accessible);
  }

  /**
   * Validate and throw if access denied
   */
  requireFolderAccess(auth: CLIAuthorization, folderId: string): void {
    if (!this.canAccessFolder(auth, folderId)) {
      throw new AccessDeniedError(`Access denied to folder: ${folderId}`);
    }
  }

  requireNoteAccess(auth: CLIAuthorization, noteId: string): void {
    if (!this.canAccessNote(auth, noteId)) {
      throw new AccessDeniedError(`Access denied to note: ${noteId}`);
    }
  }
}

export class AccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessDeniedError';
  }
}
```

- [ ] 🟥 Create CLIAccessValidator class
- [ ] 🟥 Implement canAccessFolder
- [ ] 🟥 Implement canAccessNote
- [ ] 🟥 Implement getAccessibleFolderIds
- [ ] 🟥 Create AccessDeniedError
- [ ] 🟥 Update plan docs

### 9.1.3: Folder Access Configuration UI

File: `packages/desktop/src/renderer/components/CLIFolderAccessDialog.tsx`

```tsx
import React, { useState } from 'react';
import { CLIAuthorization, FolderAccessConfig } from '../types';
import { useFolders } from '../hooks/useFolders';
import { FolderTree } from './FolderTree';

interface Props {
  authorization: CLIAuthorization;
  onSave: (folderAccess: FolderAccessConfig) => void;
  onCancel: () => void;
}

export function CLIFolderAccessDialog({ authorization, onSave, onCancel }: Props) {
  const { folders, folderTree } = useFolders();
  const [mode, setMode] = useState<'all' | 'allowlist'>(authorization.folderAccess.mode);
  const [selectedFolders, setSelectedFolders] = useState<Set<string>>(
    new Set(authorization.folderAccess.allowedFolderIds)
  );
  const [inheritSubfolders, setInheritSubfolders] = useState(
    authorization.folderAccess.inheritSubfolders
  );

  const handleSave = () => {
    onSave({
      mode,
      allowedFolderIds: Array.from(selectedFolders),
      inheritSubfolders,
    });
  };

  const toggleFolder = (folderId: string) => {
    const newSelected = new Set(selectedFolders);
    if (newSelected.has(folderId)) {
      newSelected.delete(folderId);
    } else {
      newSelected.add(folderId);
    }
    setSelectedFolders(newSelected);
  };

  return (
    <div className="dialog cli-folder-access-dialog">
      <div className="dialog-header">
        <h2>Configure Folder Access</h2>
        <p className="dialog-subtitle">CLI project at: {authorization.projectPath}</p>
      </div>

      <div className="dialog-content">
        {/* Access mode */}
        <div className="form-section">
          <label className="radio-label">
            <input
              type="radio"
              name="access-mode"
              value="all"
              checked={mode === 'all'}
              onChange={() => setMode('all')}
            />
            <span>Allow access to all folders</span>
          </label>
          <label className="radio-label">
            <input
              type="radio"
              name="access-mode"
              value="allowlist"
              checked={mode === 'allowlist'}
              onChange={() => setMode('allowlist')}
            />
            <span>Allow access to specific folders only</span>
          </label>
        </div>

        {/* Folder selection (when allowlist mode) */}
        {mode === 'allowlist' && (
          <div className="form-section">
            <h3>Select Allowed Folders</h3>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={inheritSubfolders}
                onChange={(e) => setInheritSubfolders(e.target.checked)}
              />
              <span>Include subfolders automatically</span>
            </label>

            <div className="folder-selection-tree">
              <FolderTree
                tree={folderTree}
                selectedIds={selectedFolders}
                onToggle={toggleFolder}
                showCheckboxes={true}
              />
            </div>

            {selectedFolders.size === 0 && (
              <p className="warning-text">
                No folders selected. CLI will not be able to access any notes.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="dialog-footer">
        <button className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={handleSave}>
          Save
        </button>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create CLIFolderAccessDialog component
- [ ] 🟥 Access mode selection (all vs allowlist)
- [ ] 🟥 Folder tree with checkboxes
- [ ] 🟥 Inherit subfolders option
- [ ] 🟥 Update plan docs

### 9.1.4: Update CLI Settings Panel

Add folder access configuration to the CLI settings:

```tsx
// In CLISettingsSection.tsx

<div className="cli-authorization-item">
  <div className="cli-auth-info">
    <span className="cli-auth-path">{auth.projectPath}</span>
    <span className="cli-auth-project">{auth.projectSlugPrefix}</span>
    <span className="cli-auth-last-used">Last used: {formatRelativeTime(auth.lastUsedAt)}</span>
  </div>
  <div className="cli-auth-actions">
    <button className="btn btn-sm" onClick={() => openFolderAccessDialog(auth)}>
      Configure Folders
    </button>
    <button className="btn btn-sm btn-danger" onClick={() => revokeCLIAuth(auth.id)}>
      Revoke
    </button>
  </div>
</div>
```

- [ ] 🟥 Add "Configure Folders" button to each CLI authorization
- [ ] 🟥 Show current access summary
- [ ] 🟥 Update plan docs

### 9.1.5: Write Tests

File: `packages/desktop/src/main/services/__tests__/cli-access-validator.test.ts`

```typescript
import { CLIAccessValidator } from '../cli-access-validator';

describe('CLIAccessValidator', () => {
  let validator: CLIAccessValidator;
  let mockFolderRepo: any;

  beforeEach(() => {
    mockFolderRepo = {
      getAncestorIds: jest.fn(),
      getDescendantIds: jest.fn(),
      getAllFolderIds: jest.fn(),
    };
    validator = new CLIAccessValidator(mockFolderRepo);
  });

  describe('canAccessFolder', () => {
    it('returns true when mode is "all"', () => {
      const auth = createAuth({ mode: 'all', allowedFolderIds: [], inheritSubfolders: false });
      expect(validator.canAccessFolder(auth, 'any-folder')).toBe(true);
    });

    it('returns true for directly allowed folder', () => {
      const auth = createAuth({
        mode: 'allowlist',
        allowedFolderIds: ['folder-1'],
        inheritSubfolders: false,
      });
      expect(validator.canAccessFolder(auth, 'folder-1')).toBe(true);
    });

    it('returns false for non-allowed folder', () => {
      const auth = createAuth({
        mode: 'allowlist',
        allowedFolderIds: ['folder-1'],
        inheritSubfolders: false,
      });
      expect(validator.canAccessFolder(auth, 'folder-2')).toBe(false);
    });

    it('returns true for subfolder when inheritSubfolders is true', () => {
      mockFolderRepo.getAncestorIds.mockReturnValue(['folder-1']);

      const auth = createAuth({
        mode: 'allowlist',
        allowedFolderIds: ['folder-1'],
        inheritSubfolders: true,
      });

      expect(validator.canAccessFolder(auth, 'subfolder')).toBe(true);
    });
  });
});
```

- [ ] 🟥 Write tests for canAccessFolder
- [ ] 🟥 Write tests for canAccessNote
- [ ] 🟥 Write tests for getAccessibleFolderIds
- [ ] 🟥 Update plan docs

---

## 9.2: CLI Document Commands

### 9.2.1: Note List Command

File: `packages/cli/src/commands/note/list.ts`

```typescript
import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils';
import chalk from 'chalk';

export const listCommand = new Command('list')
  .description('List notes')
  .option('--folder <id>', 'Filter by folder ID')
  .option('--recursive', 'Include notes from subfolders')
  .option('--limit <n>', 'Limit results', parseInt, 50)
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const notes = await client.listNotes({
        folderId: options.folder,
        recursive: options.recursive,
        limit: options.limit,
      });

      if (options.json) {
        console.log(JSON.stringify(notes, null, 2));
        return;
      }

      if (notes.length === 0) {
        console.log(chalk.dim('No notes found.'));
        return;
      }

      console.log(chalk.bold(`Notes (${notes.length}):\n`));

      for (const note of notes) {
        console.log(
          `${chalk.cyan(note.id.substring(0, 8))} ` +
            `${note.title} ` +
            chalk.dim(`(${formatRelativeTime(note.modified)})`)
        );
      }
    } catch (err: any) {
      if (err.code === 'ACCESS_DENIED') {
        console.error(chalk.red('Access denied to folder.'));
        console.error(chalk.dim('Configure folder access in the Notecove app settings.'));
      } else {
        console.error(chalk.red('Error:'), err.message);
      }
      process.exit(1);
    }
  });
```

- [ ] 🟥 Create `note list` command
- [ ] 🟥 Support --folder filter
- [ ] 🟥 Support --recursive option
- [ ] 🟥 Support --json output
- [ ] 🟥 Handle access denied errors
- [ ] 🟥 Update plan docs

### 9.2.2: Note Show Command

File: `packages/cli/src/commands/note/show.ts`

```typescript
export const showCommand = new Command('show')
  .description('Show note details')
  .argument('<id>', 'Note ID (or partial ID)')
  .option('--json', 'Output as JSON')
  .option('--content', 'Include full content')
  .action(async (noteId, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const note = await client.getNote(noteId, {
        includeContent: options.content,
      });

      if (options.json) {
        console.log(JSON.stringify(note, null, 2));
        return;
      }

      console.log(chalk.bold(note.title));
      console.log(chalk.dim(`ID: ${note.id}`));
      console.log('');
      console.log(`Folder:   ${note.folderPath || 'Root'}`);
      console.log(`Created:  ${formatDate(note.created)}`);
      console.log(`Modified: ${formatDate(note.modified)}`);

      if (options.content && note.content) {
        console.log('');
        console.log(chalk.bold('Content:'));
        console.log(note.content);
      }
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `note show` command
- [ ] 🟥 Support partial ID lookup
- [ ] 🟥 Support --content option
- [ ] 🟥 Support --json output
- [ ] 🟥 Update plan docs

### 9.2.3: Note Create Command

File: `packages/cli/src/commands/note/create.ts`

```typescript
export const createCommand = new Command('create')
  .description('Create a new note')
  .argument('<title>', 'Note title')
  .option('--folder <id>', 'Folder ID (defaults to root)')
  .option('--content <text>', 'Initial content')
  .option('--content-file <path>', 'Read content from file')
  .action(async (title, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    let content = options.content;
    if (options.contentFile) {
      content = await fs.readFile(options.contentFile, 'utf-8');
    }

    try {
      const note = await client.createNote({
        title,
        folderId: options.folder,
        content,
      });

      console.log(chalk.green('✓ Note created'));
      console.log(`  ID: ${chalk.cyan(note.id)}`);
      console.log(`  Title: ${note.title}`);
      console.log(`  Folder: ${note.folderPath || 'Root'}`);
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `note create` command
- [ ] 🟥 Accept title as argument
- [ ] 🟥 Support --folder option
- [ ] 🟥 Support --content and --content-file
- [ ] 🟥 Update plan docs

### 9.2.4: Note Edit Command

File: `packages/cli/src/commands/note/edit.ts`

```typescript
export const editCommand = new Command('edit')
  .description('Edit a note')
  .argument('<id>', 'Note ID')
  .option('--title <title>', 'New title')
  .option('--content <text>', 'New content')
  .option('--content-file <path>', 'Read new content from file')
  .option('--append <text>', 'Append to content')
  .option('--append-file <path>', 'Append content from file')
  .action(async (noteId, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const updates: NoteUpdate = {};

    if (options.title) {
      updates.title = options.title;
    }

    if (options.content) {
      updates.content = options.content;
    } else if (options.contentFile) {
      updates.content = await fs.readFile(options.contentFile, 'utf-8');
    }

    if (options.append) {
      updates.appendContent = options.append;
    } else if (options.appendFile) {
      updates.appendContent = await fs.readFile(options.appendFile, 'utf-8');
    }

    try {
      const note = await client.updateNote(noteId, updates);

      console.log(chalk.green('✓ Note updated'));
      console.log(`  ID: ${chalk.cyan(note.id)}`);
      console.log(`  Title: ${note.title}`);
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `note edit` command
- [ ] 🟥 Support --title option
- [ ] 🟥 Support --content and --content-file
- [ ] 🟥 Support --append and --append-file
- [ ] 🟥 Update plan docs

### 9.2.5: Note Delete Command

File: `packages/cli/src/commands/note/delete.ts`

```typescript
export const deleteCommand = new Command('delete')
  .description('Delete a note')
  .argument('<id>', 'Note ID')
  .option('--force', 'Skip confirmation')
  .action(async (noteId, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const note = await client.getNote(noteId);

      if (!options.force) {
        const confirm = await promptConfirm(`Delete note "${note.title}"?`);
        if (!confirm) {
          console.log('Cancelled.');
          return;
        }
      }

      await client.deleteNote(noteId);
      console.log(chalk.green('✓ Note deleted'));
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `note delete` command
- [ ] 🟥 Confirmation prompt
- [ ] 🟥 --force to skip confirmation
- [ ] 🟥 Update plan docs

### 9.2.6: Note Search Command

File: `packages/cli/src/commands/note/search.ts`

```typescript
export const searchCommand = new Command('search')
  .description('Search notes by text')
  .argument('<query>', 'Search query')
  .option('--folder <id>', 'Limit to folder')
  .option('--json', 'Output as JSON')
  .action(async (query, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const results = await client.searchNotes(query, {
        folderId: options.folder,
      });

      if (options.json) {
        console.log(JSON.stringify(results, null, 2));
        return;
      }

      if (results.length === 0) {
        console.log(chalk.dim('No matching notes.'));
        return;
      }

      console.log(chalk.bold(`Search results for "${query}":\n`));

      for (const result of results) {
        console.log(`${chalk.cyan(result.id.substring(0, 8))} ${result.title}`);
        if (result.matchedContent) {
          console.log(chalk.dim(`  ...${result.matchedContent}...`));
        }
      }
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `note search` command
- [ ] 🟥 Full-text search
- [ ] 🟥 Show matched snippets
- [ ] 🟥 Update plan docs

### 9.2.7: Wire Up Note Commands

File: `packages/cli/src/commands/note/index.ts`

```typescript
import { Command } from 'commander';
import { listCommand } from './list';
import { showCommand } from './show';
import { createCommand } from './create';
import { editCommand } from './edit';
import { deleteCommand } from './delete';
import { searchCommand } from './search';

export const noteCommand = new Command('note').description('Note management');

noteCommand.addCommand(listCommand);
noteCommand.addCommand(showCommand);
noteCommand.addCommand(createCommand);
noteCommand.addCommand(editCommand);
noteCommand.addCommand(deleteCommand);
noteCommand.addCommand(searchCommand);
```

- [ ] 🟥 Create note command group
- [ ] 🟥 Wire up all subcommands
- [ ] 🟥 Update plan docs

### 9.2.8: Write Tests

- [ ] 🟥 Test note list command
- [ ] 🟥 Test note show command
- [ ] 🟥 Test note create command
- [ ] 🟥 Test note edit command
- [ ] 🟥 Test note delete command
- [ ] 🟥 Test note search command
- [ ] 🟥 Test access denied handling
- [ ] 🟥 Update plan docs

---

## 9.3: CLI Folder Commands

### 9.3.1: Folder List Command

File: `packages/cli/src/commands/folder/list.ts`

```typescript
import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils';
import chalk from 'chalk';

export const listCommand = new Command('list')
  .description('List folders')
  .option('--tree', 'Show as tree')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const folders = await client.listFolders();

      if (options.json) {
        console.log(JSON.stringify(folders, null, 2));
        return;
      }

      if (folders.length === 0) {
        console.log(chalk.dim('No folders.'));
        return;
      }

      if (options.tree) {
        printFolderTree(folders);
      } else {
        console.log(chalk.bold('Folders:\n'));
        for (const folder of folders) {
          console.log(`${chalk.cyan(folder.id.substring(0, 8))} ${folder.path || folder.name}`);
        }
      }
    } catch (err: any) {
      handleError(err);
    }
  });

function printFolderTree(folders: Folder[]) {
  // Build tree structure
  const byParent = new Map<string | null, Folder[]>();
  for (const folder of folders) {
    const key = folder.parentId || null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(folder);
  }

  // Print recursively
  function printLevel(parentId: string | null, prefix: string) {
    const children = byParent.get(parentId) || [];
    children.sort((a, b) => a.name.localeCompare(b.name));

    for (let i = 0; i < children.length; i++) {
      const folder = children[i];
      const isLast = i === children.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      const childPrefix = isLast ? '    ' : '│   ';

      console.log(
        `${prefix}${branch}${chalk.cyan(folder.name)} ${chalk.dim(`(${folder.id.substring(0, 8)})`)}`
      );
      printLevel(folder.id, prefix + childPrefix);
    }
  }

  console.log(chalk.bold('Folder tree:\n'));
  printLevel(null, '');
}
```

- [ ] 🟥 Create `folder list` command
- [ ] 🟥 Support --tree view
- [ ] 🟥 Support --json output
- [ ] 🟥 Update plan docs

### 9.3.2: Folder Show Command

File: `packages/cli/src/commands/folder/show.ts`

```typescript
export const showCommand = new Command('show')
  .description('Show folder details')
  .argument('<id>', 'Folder ID (or partial ID)')
  .option('--json', 'Output as JSON')
  .action(async (folderId, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const folder = await client.getFolder(folderId);

      if (options.json) {
        console.log(JSON.stringify(folder, null, 2));
        return;
      }

      console.log(chalk.bold(folder.name));
      console.log(chalk.dim(`ID: ${folder.id}`));
      console.log('');
      console.log(`Path:     ${folder.path || '/'}`);
      console.log(`Parent:   ${folder.parentId || '(root)'}`);
      console.log(`Notes:    ${folder.noteCount}`);
      console.log(`Tasks:    ${folder.taskCount}`);
      console.log(`Children: ${folder.childCount}`);
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `folder show` command
- [ ] 🟥 Show folder details
- [ ] 🟥 Show note/task counts
- [ ] 🟥 Update plan docs

### 9.3.3: Folder Create Command

File: `packages/cli/src/commands/folder/create.ts`

```typescript
export const createCommand = new Command('create')
  .description('Create a new folder')
  .argument('<name>', 'Folder name')
  .option('--parent <id>', 'Parent folder ID')
  .action(async (name, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const folder = await client.createFolder({
        name,
        parentId: options.parent,
      });

      console.log(chalk.green('✓ Folder created'));
      console.log(`  ID: ${chalk.cyan(folder.id)}`);
      console.log(`  Name: ${folder.name}`);
      console.log(`  Path: ${folder.path}`);
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `folder create` command
- [ ] 🟥 Accept name as argument
- [ ] 🟥 Support --parent option
- [ ] 🟥 Update plan docs

### 9.3.4: Folder Delete Command

File: `packages/cli/src/commands/folder/delete.ts`

```typescript
export const deleteCommand = new Command('delete')
  .description('Delete a folder')
  .argument('<id>', 'Folder ID')
  .option('--force', 'Skip confirmation')
  .option('--recursive', 'Delete contents (required if folder is not empty)')
  .action(async (folderId, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const folder = await client.getFolder(folderId);

      const hasContents = folder.noteCount > 0 || folder.taskCount > 0 || folder.childCount > 0;

      if (hasContents && !options.recursive) {
        console.error(chalk.red('Folder is not empty.'));
        console.error(
          chalk.dim(
            `Contains: ${folder.noteCount} notes, ${folder.taskCount} tasks, ${folder.childCount} subfolders`
          )
        );
        console.error(chalk.dim('Use --recursive to delete contents.'));
        process.exit(1);
      }

      if (!options.force) {
        let message = `Delete folder "${folder.name}"?`;
        if (hasContents) {
          message = `Delete folder "${folder.name}" and all its contents?`;
        }
        const confirm = await promptConfirm(message);
        if (!confirm) {
          console.log('Cancelled.');
          return;
        }
      }

      await client.deleteFolder(folderId, { recursive: options.recursive });
      console.log(chalk.green('✓ Folder deleted'));
    } catch (err: any) {
      handleError(err);
    }
  });
```

- [ ] 🟥 Create `folder delete` command
- [ ] 🟥 Check for contents
- [ ] 🟥 --recursive option
- [ ] 🟥 Confirmation prompt
- [ ] 🟥 Update plan docs

### 9.3.5: Wire Up Folder Commands

File: `packages/cli/src/commands/folder/index.ts`

```typescript
import { Command } from 'commander';
import { listCommand } from './list';
import { showCommand } from './show';
import { createCommand } from './create';
import { deleteCommand } from './delete';

export const folderCommand = new Command('folder').description('Folder management');

folderCommand.addCommand(listCommand);
folderCommand.addCommand(showCommand);
folderCommand.addCommand(createCommand);
folderCommand.addCommand(deleteCommand);
```

- [ ] 🟥 Create folder command group
- [ ] 🟥 Wire up all subcommands
- [ ] 🟥 Update plan docs

### 9.3.6: Write Tests

- [ ] 🟥 Test folder list command
- [ ] 🟥 Test folder list --tree
- [ ] 🟥 Test folder show command
- [ ] 🟥 Test folder create command
- [ ] 🟥 Test folder delete command
- [ ] 🟥 Test recursive delete
- [ ] 🟥 Update plan docs

---

## 9.4: API Protocol Updates

### 9.4.1: Add Note Endpoints

File: `packages/desktop/src/main/api/note-routes.ts`

```typescript
import { FastifyInstance } from 'fastify';
import { validateCLIAuth } from './middleware';
import { CLIAccessValidator } from '../services/cli-access-validator';

export function registerNoteRoutes(app: FastifyInstance, validator: CLIAccessValidator) {
  // List notes
  app.get(
    '/api/notes',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { folderId, recursive, limit } = request.query as any;
      const auth = request.cliAuth!;

      // Validate folder access
      if (folderId) {
        validator.requireFolderAccess(auth, folderId);
      }

      // Get accessible folders if no specific folder requested
      const folderIds = folderId ? [folderId] : validator.getAccessibleFolderIds(auth);

      const notes = await noteRepo.listNotes({
        folderIds,
        recursive,
        limit: limit || 50,
      });

      return { notes };
    }
  );

  // Get note
  app.get(
    '/api/notes/:id',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { id } = request.params as any;
      const { includeContent } = request.query as any;
      const auth = request.cliAuth!;

      validator.requireNoteAccess(auth, id);

      const note = await noteRepo.getNote(id, { includeContent });
      if (!note) {
        return reply.status(404).send({ error: 'Note not found' });
      }

      return { note };
    }
  );

  // Create note
  app.post(
    '/api/notes',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { title, folderId, content } = request.body as any;
      const auth = request.cliAuth!;

      const targetFolderId = folderId || getDefaultAccessibleFolder(auth);
      validator.requireFolderAccess(auth, targetFolderId);

      const note = await noteRepo.createNote({
        title,
        folderId: targetFolderId,
        content,
      });

      return { note };
    }
  );

  // Update note
  app.patch(
    '/api/notes/:id',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { id } = request.params as any;
      const { title, content, appendContent } = request.body as any;
      const auth = request.cliAuth!;

      validator.requireNoteAccess(auth, id);

      const note = await noteRepo.updateNote(id, {
        title,
        content,
        appendContent,
      });

      return { note };
    }
  );

  // Delete note
  app.delete(
    '/api/notes/:id',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { id } = request.params as any;
      const auth = request.cliAuth!;

      validator.requireNoteAccess(auth, id);

      await noteRepo.deleteNote(id);

      return { success: true };
    }
  );

  // Search notes
  app.get(
    '/api/notes/search',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { q, folderId } = request.query as any;
      const auth = request.cliAuth!;

      const folderIds = folderId
        ? validator.canAccessFolder(auth, folderId)
          ? [folderId]
          : []
        : validator.getAccessibleFolderIds(auth);

      const results = await noteRepo.searchNotes(q, { folderIds });

      return { results };
    }
  );
}
```

- [ ] 🟥 Add GET /api/notes endpoint
- [ ] 🟥 Add GET /api/notes/:id endpoint
- [ ] 🟥 Add POST /api/notes endpoint
- [ ] 🟥 Add PATCH /api/notes/:id endpoint
- [ ] 🟥 Add DELETE /api/notes/:id endpoint
- [ ] 🟥 Add GET /api/notes/search endpoint
- [ ] 🟥 Validate access on all endpoints
- [ ] 🟥 Update plan docs

### 9.4.2: Add Folder Endpoints

File: `packages/desktop/src/main/api/folder-routes.ts`

```typescript
export function registerFolderRoutes(app: FastifyInstance, validator: CLIAccessValidator) {
  // List folders
  app.get(
    '/api/folders',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const auth = request.cliAuth!;

      // Only return accessible folders
      const accessibleIds = validator.getAccessibleFolderIds(auth);
      const folders = await folderRepo.getFolders(accessibleIds);

      return { folders };
    }
  );

  // Get folder
  app.get(
    '/api/folders/:id',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { id } = request.params as any;
      const auth = request.cliAuth!;

      validator.requireFolderAccess(auth, id);

      const folder = await folderRepo.getFolder(id);
      if (!folder) {
        return reply.status(404).send({ error: 'Folder not found' });
      }

      return { folder };
    }
  );

  // Create folder
  app.post(
    '/api/folders',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { name, parentId } = request.body as any;
      const auth = request.cliAuth!;

      // Must have access to parent folder (or root if no parent)
      if (parentId) {
        validator.requireFolderAccess(auth, parentId);
      } else {
        // Creating at root requires "all" access mode
        if (auth.folderAccess.mode !== 'all') {
          throw new AccessDeniedError('Cannot create folder at root with limited access');
        }
      }

      const folder = await folderRepo.createFolder({ name, parentId });

      return { folder };
    }
  );

  // Delete folder
  app.delete(
    '/api/folders/:id',
    {
      preHandler: validateCLIAuth,
    },
    async (request, reply) => {
      const { id } = request.params as any;
      const { recursive } = request.query as any;
      const auth = request.cliAuth!;

      validator.requireFolderAccess(auth, id);

      await folderRepo.deleteFolder(id, { recursive: recursive === 'true' });

      return { success: true };
    }
  );
}
```

- [ ] 🟥 Add GET /api/folders endpoint
- [ ] 🟥 Add GET /api/folders/:id endpoint
- [ ] 🟥 Add POST /api/folders endpoint
- [ ] 🟥 Add DELETE /api/folders/:id endpoint
- [ ] 🟥 Validate access on all endpoints
- [ ] 🟥 Update plan docs

### 9.4.3: Update CLI Client

File: `packages/cli/src/client.ts`

```typescript
// Add note methods
async listNotes(filter: NoteFilter): Promise<Note[]> {
  const response = await this.request('GET', '/api/notes', { params: filter });
  return response.notes;
}

async getNote(id: string, options?: { includeContent?: boolean }): Promise<Note> {
  const response = await this.request('GET', `/api/notes/${id}`, { params: options });
  return response.note;
}

async createNote(params: CreateNoteParams): Promise<Note> {
  const response = await this.request('POST', '/api/notes', { body: params });
  return response.note;
}

async updateNote(id: string, updates: NoteUpdate): Promise<Note> {
  const response = await this.request('PATCH', `/api/notes/${id}`, { body: updates });
  return response.note;
}

async deleteNote(id: string): Promise<void> {
  await this.request('DELETE', `/api/notes/${id}`);
}

async searchNotes(query: string, options?: { folderId?: string }): Promise<SearchResult[]> {
  const response = await this.request('GET', '/api/notes/search', {
    params: { q: query, ...options }
  });
  return response.results;
}

// Add folder methods
async listFolders(): Promise<Folder[]> {
  const response = await this.request('GET', '/api/folders');
  return response.folders;
}

async getFolder(id: string): Promise<Folder> {
  const response = await this.request('GET', `/api/folders/${id}`);
  return response.folder;
}

async createFolder(params: CreateFolderParams): Promise<Folder> {
  const response = await this.request('POST', '/api/folders', { body: params });
  return response.folder;
}

async deleteFolder(id: string, options?: { recursive?: boolean }): Promise<void> {
  await this.request('DELETE', `/api/folders/${id}`, { params: options });
}
```

- [ ] 🟥 Add note methods to client
- [ ] 🟥 Add folder methods to client
- [ ] 🟥 Handle access denied responses
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

**Desktop:**

- `packages/desktop/src/main/services/cli-access-validator.ts`
- `packages/desktop/src/main/api/note-routes.ts`
- `packages/desktop/src/main/api/folder-routes.ts`
- `packages/desktop/src/renderer/components/CLIFolderAccessDialog.tsx`

**CLI:**

- `packages/cli/src/commands/note/list.ts`
- `packages/cli/src/commands/note/show.ts`
- `packages/cli/src/commands/note/create.ts`
- `packages/cli/src/commands/note/edit.ts`
- `packages/cli/src/commands/note/delete.ts`
- `packages/cli/src/commands/note/search.ts`
- `packages/cli/src/commands/note/index.ts`
- `packages/cli/src/commands/folder/list.ts`
- `packages/cli/src/commands/folder/show.ts`
- `packages/cli/src/commands/folder/create.ts`
- `packages/cli/src/commands/folder/delete.ts`
- `packages/cli/src/commands/folder/index.ts`

**Tests:**

- `packages/desktop/src/main/services/__tests__/cli-access-validator.test.ts`
- `packages/cli/src/commands/__tests__/note.test.ts`
- `packages/cli/src/commands/__tests__/folder.test.ts`

---

## Completion Checklist

- [ ] Folder access control implemented
- [ ] UI for configuring folder access
- [ ] All note commands implemented
- [ ] All folder commands implemented
- [ ] Access validation on all API endpoints
- [ ] All unit tests pass
- [ ] Integration tests pass
- [ ] PLAN.md updated with progress
