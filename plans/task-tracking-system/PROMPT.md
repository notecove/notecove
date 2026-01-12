I want a simple task tracker for notecove. Tasks should be a special flavor of note, in that it's a crdt based document like them and probably stored similarly, though maybe there should be a tasks subfolder of the SD (I'll want pros/cons to how separated notes and tasks fundamentally should be with respect to replication/activity logging, etc.)

The fields on a task should be:

- Project
- id
- title
- description - CRDT (note content)
- priority
- type: bug, feature, chore
- attachments (the extra attachment types should be considered for enabling for notes
  - PDFs
  - images
  - video
  - links
  - notes
  - other tasks
- parent task
- discovered from (task)
- blocks (task)

I want JIRA style slugs like SOMEPROJ-{22-char condensed UUID} for notes. Users can address a slug with the shortest unique prefix of the 22 char condensed uuid, and we can display it as SOMEPROJ-{UNIQUE_PREFIX}|{REST OF UUID}, so the user can know what they need to provide. The UNIQUE_PREFIX part may later not be unique, in which case, the cli should report the error and return the slugs and titles of the matching titles. I could think that maybe it should include 2 or three additional chars of the compressed uuid just to ensure some longer longevity that the human known slug would have. These uniqueness bits are scoped to the project, not globally, so that you can have two slugs like PROJ_ONE-a and PROJ_TWO-a.

The description should be content like a regular note and use the note editor. So anything you can do in a note, you can do in a task description.

I also want a CLI for an LLM like claude code to interact with tasks. It should not have all the logic for them, but should use a running notecove to interact with them (sorta client server). It should look for a .notecove file/folder in it's folder parent path (i.e. .., ../.., ../../.., and so on up to $HOMEDIR or /) which will tell it which notecove profile and instance to talk to. If this doesn't exist, it should first fail with an error message saying so, and give an example of a CLI invocation that will help them set it up.

For running notecove instances, there should be a file in an appropriate place (either homedir, or some more application common place like ~/Library/Application Support/Notecove, on a per-platform basis -- so Linux and windows would have different paths for this), for notecove instances to register their instance, profile (name and id), and whatever connectivity path (assuming unix or tcp socket) to talk to them over.

We'll probably want some kind of access control, so if I have two notecoves running and make sure that CLI instance x can't talk to notecove instances other than the one it's permissioned for.

CLI

stickers

colors
