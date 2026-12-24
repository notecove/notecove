# CLI Conventions

## JSON Output (`--json` flag)

All commands that support `--json` must follow these rules to ensure agents and scripts can consume the output predictably without per-command special-casing.

### Output Shape by Command Type

| Command type               | `--json` output          | Example                          |
| -------------------------- | ------------------------ | -------------------------------- |
| **List**                   | Flat array of items      | `[{...}, {...}]`                 |
| **Create / show / edit**   | The item object directly | `{id: "...", title: "...", ...}` |
| **Delete**                 | The deleted item object  | `{id: "...", title: "...", ...}` |
| **Mutation (pin, change)** | The updated item object  | `{id: "...", pinned: true, ...}` |

### Rules

1. **List commands return flat arrays** — never wrapped in an object, never grouped by a parent entity. Each item in the array already carries its parent reference (e.g., `sdId` on folder objects).

2. **Single-item commands return the object directly** — not wrapped in `{ data: ... }` or similar envelopes.

3. **Delete commands return the deleted object** — fetched before deletion so the caller knows what was removed. Do not return `{ success: true }` or similar.

4. **Mutation commands return the updated object** — the full object after the mutation, so the caller does not need a follow-up `show` call.

5. **Errors use `console.error` + `process.exit(1)`** — no structured JSON error shape. Errors are always distinguishable by the non-zero exit code.

6. **Interactive prompts are skipped when `--json` is active** — since scripts using `--json` cannot handle interactive stdin. For destructive commands (delete), `--json` implies `--force`.

### Adding a New Command

When implementing a new command that supports `--json`:

```typescript
if (options.json) {
  console.log(JSON.stringify(result, null, 2));
  return;
}
// human-readable output below
```

For list commands, flatten before outputting:

```typescript
if (options.json) {
  const items = groupedResult.groups.flatMap((g) => g.items);
  console.log(JSON.stringify(items, null, 2));
  return;
}
```
