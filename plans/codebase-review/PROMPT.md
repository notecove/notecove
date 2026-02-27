Full systematic code review of the codebase. Look for:

- Duplicative code that should be common
- Abstractions that are too much or too little
- Race conditions, concurrency issues (especially CRDT/sync)
- Edge cases, off-by-one errors
- Error handling gaps
- Null/undefined safety
- Architecture and coupling concerns
- Maintainability (naming, dead code, unnecessary complexity)
- Security (input validation, injection, auth boundaries)
- Performance (N+1, hot paths, things that will blow up at scale)
- Tests that test implementation details vs meaningful behavior

Also: argue against the design and what would you do differently?

Output: a report that could be thrown at /feature to go fix things.
