CLI server-side project scoping enforcement. Currently, CLI auth authorizes for a specific project via projectSlugPrefix, but NO endpoints actually enforce this - every endpoint returns/operates on data from all projects, all SDs, all folders.

Requirements:

1. Server-side enforcement - the CLI client should not be trusted to self-scope
2. Support authorizing for more than one project (but not all by default)
3. Notes should be at least SD-scoped, and possibly folder-scoped (configurable)
4. "All projects", "all SDs", "all folders" should be possible but must be explicitly requested
5. Every endpoint must enforce scoping - tasks, notes, folders, projects, search, open, comments, relationships

Current auth model stores: { projectSlugPrefix, cwd, sharedSecret, createdAt }
This needs to expand to support multi-project and SD/folder scoping.

Key design decisions needed:

- How to represent "authorized for projects A and B but not C" in the auth model
- How to represent SD and folder access scoping
- How the CLI init flow changes to support multi-project auth
- Whether to use a whitelist or blacklist model
- How "all" access is represented and requested
