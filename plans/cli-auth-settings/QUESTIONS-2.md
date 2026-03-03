# Questions 2 - Project Management Move + Scope Clarification

## Context

You want to move project management from the Settings dialog into the left nav, matching the smart folder pattern:

- **Smart Folders heading**: count badge + `+` button to create
- **Smart Folder items**: three-dot menu → Edit / Duplicate / Delete
- **Projects heading currently**: count badge, **no** `+` button, **no** three-dot menu on items

## Questions

1. **Scope for this branch**: The CLI auth settings tab is a contained change. Moving project management is a bigger structural refactor (touching FolderPanel, ProjectsSection, removing ProjectsSettings from SettingsDialog, building a ProjectDialog similar to SmartFolderDialog). Should both go in this branch, or should the project move be a separate feature branch?

Both go in this branch

2. **Project three-dot menu actions**: Smart folders have Edit / Duplicate / Delete. Projects currently support:
   - Edit (settings: name, slug prefix, states, task types)
   - Delete (soft-delete with restore option)
   - Purge (permanent delete of soft-deleted projects)
   - Restore (un-delete)

   What should the three-dot menu contain for an active project? My suggestion: **Edit** / **Delete**. And for a deleted project shown via "Show Deleted" toggle: **Restore** / **Purge Forever**. Sound right?

sounds right

3. **"Show Deleted" toggle**: Currently in ProjectsSettings there's a "Show Deleted" button that reveals soft-deleted projects. Where should this go in the left nav? Options:
   - A toggle in the Projects section header
   - An item in a "..." overflow menu on the Projects heading itself
   - Deleted projects just don't appear in the nav (manage via some other mechanism)

what do you recommend?

4. **Project creation dialog**: The current `CreateProjectDialog` picks an SD, enters a name, and a slug prefix. Should this remain as-is (just triggered from the `+` button in the nav instead of the settings panel)?

yes

5. **Project edit dialog**: The current `ProjectSettingsPanel` is fairly involved (name, slug, project states, task types). Should this open as a dialog (like SmartFolderDialog) triggered from three-dot → Edit? Or should clicking the three-dot → Edit navigate somewhere else?

triggered from the three dot

6. **Website screenshots**: You mentioned screenshots for all settings tabs. Should that be part of this branch's work, or is that a separate documentation pass?

yes part of this work
