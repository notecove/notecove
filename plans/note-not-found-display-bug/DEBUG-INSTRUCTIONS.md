# Debug Instructions for Inter-Note Link Issue

I've created debug tooling to help diagnose why specific notes show as `[[[Note not found]]]`. Here's how to use it:

## Step 1: Rebuild the App

On the machine with the issue, rebuild the desktop app to get the debug handler:

```bash
cd /path/to/notecove-2
pnpm --filter @notecove/desktop build
```

Or simply restart the development build if you're running in dev mode:

```bash
pnpm --filter @notecove/desktop dev
```

## Step 2: Open Developer Tools

In NoteCove:

1. Go to **View > Toggle Developer Tools**
2. Or press **Cmd+Shift+I** (Mac) / **Ctrl+Shift+I** (Windows/Linux)

The developer console will open.

## Step 3: Get the Note ID

1. Open a note that has a broken link showing `[[[Note not found]]]`
2. Right-click on the broken link text in the editor
3. Look at the markdown source or the link format - it should be something like `[[abc123xyz456...]]`
4. Copy the note ID (the part between `[[` and `]]`)

## Step 4: Run the Debug Command

In the developer console, paste and run:

```javascript
await window.electronAPI.link.debugNoteResolution('PASTE_NOTE_ID_HERE');
```

Replace `PASTE_NOTE_ID_HERE` with the actual note ID from step 3.

For example:

```javascript
await window.electronAPI.link.debugNoteResolution('a1b2c3d4e5f6g7h8j9k0m1n2');
```

## Step 5: Copy the Output

The command will return a debug object with detailed information. Please copy the entire output and share it with me.

The output will look something like:

```javascript
{
  noteId: "a1b2c3d4e5f6g7h8j9k0m1n2",
  existsInDatabase: true,
  noteData: {
    id: "a1b2c3d4e5f6g7h8j9k0m1n2",
    title: "My Note Title",
    deleted: false,
    sdId: "storage-dir-id",
    created: 1702234567890,
    modified: 1702234600000
  },
  isTask: true,
  taskData: { /* task details */ },
  foundInGetActiveNotes: false,
  foundInSearchNotesForAutocomplete: false,
  allActiveNotesCount: 150,
  searchResults: [...]
}
```

## What to Look For

Key fields to check:

- **existsInDatabase**: Should be `true` if the note exists
- **noteData.deleted**: Should be `false` for active notes
- **isTask**: Whether this note is also a task
- **foundInGetActiveNotes**: Whether `getActiveNotes()` returns this note
- **foundInSearchNotesForAutocomplete**: Whether search finds it

## Multiple Broken Links?

If you have multiple broken links, please run the debug command for 2-3 different broken links to see if there's a pattern.

## Alternative: If Developer Console Isn't Working

If you can't access the developer console, please provide:

1. The exact link syntax from the markdown (copy the `[[...]]` part)
2. Run this SQL query in Tools > Advanced > Database Query:

   ```sql
   SELECT id, title, deleted, sd_id, created, modified
   FROM notes
   WHERE id = 'THE_NOTE_ID';

   SELECT * FROM tasks WHERE note_id = 'THE_NOTE_ID';
   ```

3. Share the results

---

Once I see the debug output, I'll be able to pinpoint exactly why the link isn't resolving!
