/**
 * Did You Know? tips — surfaced once per startup to help users discover features.
 *
 * Each tip has:
 *   id        — stable identifier (never reorder/reuse these)
 *   title     — short heading shown in the dialog
 *   content   — markdown string rendered with ReactMarkdown
 *   imageSrc  — optional path to a bundled screenshot asset
 */

export interface Tip {
  id: string;
  title: string;
  content: string;
  imageSrc?: string;
}

export const TIPS: Tip[] = [
  {
    id: 'folder-links',
    title: 'Link to folders',
    content:
      'Type `[[f:` and start typing a folder name to create a clickable folder link. The link chip updates live if you rename the folder.',
  },
  {
    id: 'note-links',
    title: 'Link to other notes',
    content:
      'Type `[[` and start typing a note name to create a clickable note link. The link chip updates live when you rename the note.',
  },
  {
    id: 'task-links',
    title: 'Reference tasks in notes',
    content:
      "Type `[[T:` to insert a task link. The chip shows the task's current state color so you always know its status at a glance.",
  },
  {
    id: 'presentation-mode',
    title: 'Turn notes into slideshows',
    content:
      'Any note with headings becomes a presentation. Use **View → Present** to start — each heading becomes a slide.',
  },
  {
    id: 'speaker-notes',
    title: 'Speaker notes in presentations',
    content:
      'For Presentation Mode, use :::speaker on a line by itself in a note, and the content will show as speaker notes until it encounters ::: by itself on a line',
  },
  {
    id: 'multiple-profiles',
    title: 'Multiple profiles',
    content:
      'Keep work and personal notes completely separate with profiles — each has its own storage, settings, and sync configuration.',
  },
  {
    id: 'kanban',
    title: 'Kanban board view',
    content:
      'Switch any project to board view to drag tasks between states. Open a project and click the board icon in the toolbar.',
  },
  {
    id: 'kanban-columns',
    title: 'Customize kanban boards',
    content:
      'You can create custom kanban board views to filter the tasks that get shown on a per column basis to group things however you need',
  },
  {
    id: 'cloud-sync',
    title: 'Sync via cloud drive',
    content:
      'Store your notes in Dropbox, iCloud Drive, Google Drive, or OneDrive — they sync automatically across all your Devices.',
  },
  {
    id: 'tags',
    title: 'Organize with tags',
    content:
      'Add `#tags` anywhere in a note to group and filter. Tags appear in the sidebar for quick filtering.',
  },
  {
    id: 'smart-folders',
    title: 'Smart Folders',
    content:
      'Create smart folders that automatically collect notes matching rules — by tag, date range, keyword, or folder.',
  },
  {
    id: 'search',
    title: 'Full-text search',
    content:
      'Press **⌘F** (Mac) or **Ctrl+F** (Windows/Linux) to search all notes instantly. Matching text is highlighted directly in the editor.',
  },
  {
    id: 'code-blocks',
    title: 'Syntax-highlighted code',
    content:
      'Wrap code in triple backticks with the language name for syntax highlighting:\n\n````\n```python\nprint("hello")\n```\n````',
  },
  {
    id: 'checkboxes',
    title: 'Checkbox lists',
    content:
      'Start a line with `- [ ]` to create a checkbox. Click it to toggle — or use `- [x]` to start checked.',
  },
  {
    id: 'print-pdf',
    title: 'Print or export to PDF',
    content: 'Use **File → Print** to print any note or save it as a PDF with a clean layout.',
  },
  {
    id: 'note-history',
    title: 'Note history',
    content:
      'Every edit is saved. Use **Tools → Advanced → Show History** to browse previous versions and restore any of them.',
  },
  {
    id: 'cli',
    title: 'Access notes from the terminal',
    content:
      'The `notecove` CLI lets you create, search, and read notes directly from your terminal — great for scripting or AI agent integration.',
  },
  {
    id: 'multiple-storage-dirs',
    title: 'Multiple storage directories',
    content:
      'A single profile can have more than one storage directory — like separate vaults for different projects or clients. Add one in **Settings → Storage**.',
  },
  {
    id: 'dark-mode',
    title: 'Light, dark, or your own theme',
    content:
      'NoteCove follows your system appearance by default. Pick a specific theme — including several dark variants — in **Settings → Appearance**.',
  },
  {
    id: 'nested-folders',
    title: 'Nested folders',
    content:
      'Folders can be nested as deep as you like. Drag and drop to reorganize — the hierarchy syncs across your machines.',
  },
  {
    id: 'note-windows',
    title: 'Open notes in separate windows',
    content:
      'Double-click a note or task in the list to pop it out — useful for side-by-side writing.',
  },
  {
    id: 'backlinks-panel',
    title: 'See what links to your note',
    content:
      'Open **View → View Backlinks** to see every note and task that links to the current one. If semantic search is enabled, a "Similar Items" section also surfaces related notes automatically.',
  },
  {
    id: 'outline-panel',
    title: 'Navigate long notes with the outline',
    content:
      'Press **⌘⇧O** (Mac) or **Ctrl+Shift+O** (Windows/Linux) to toggle the outline panel. It shows all your headings as a clickable table of contents pinned to the left of the editor.',
  },
  {
    id: 'semantic-search',
    title: 'Search by meaning, not just keywords',
    content:
      'Open Advanced Search (**⌘⌥F** / **Ctrl+Alt+F**) and click the brain icon to enable semantic search. It finds notes that are conceptually related to your query, even if they share no words with it.',
  },
  {
    id: 'pomodoro-timer',
    title: 'Built-in Pomodoro timer',
    content:
      'Click the timer icon in the status bar to start a Pomodoro session. NoteCove tracks how many words you write during each work interval — a handy writing metric without any extra setup.',
  },
  {
    id: 'ios-widgets',
    title: 'NoteCove on your home screen',
    content:
      'The iOS app includes two home screen widgets: **Smart Folder** (shows matching notes and tasks at a glance) and **Quick Add Task** (one tap to create a task, optionally pre-selecting a project).',
  },
];
