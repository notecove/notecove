# Rich-Text Comments

**Status:** Active
**Tags:** comments, rich-text, prosemirror, contentJson, cli, ios, desktop, attachments

## Overview

Comment threads and replies on notes and tasks carry rich text (GH #53). The rich body is stored as an optional ProseMirror JSON string, `contentJson`, next to the legacy plain-text `content`.

## Storage

- `contentJson` is an optional string field on both comment threads and replies, in the note's or task's Y.Doc. SQL caches it as `content_json` (desktop schema v53, iOS GRDB migration v37). The CRDT is the authority; SQL is a write-through cache.
- **New comments write only `contentJson`, with `content: ''`.** Legacy comments have `content` and no `contentJson` and still render. Older clients that only know `content` show an empty comment body for new comments; this is accepted.
- **Never read `content` directly.** All consumers (renderers, previews, CLI, MCP, print) go through the helpers in `packages/shared/src/comments/rich-content.ts`:
  - `commentPlainText(fields)` — plain text for previews and search
  - `commentMarkdown(fields)` — markdown for CLI/agents
  - `markdownToCommentJson`, `commentContentJsonFromInput` — build `contentJson` from markdown or ProseMirror input
  - `sanitizeCommentDoc` — applied on every write path
  - `commentImageIds` — image references inside a comment
- New fields on syncable entities must follow `ADR/testing/sync-test-guardrails.md`.

## Safety

`sanitizeCommentDoc` runs on write and on render. Links keep only `http`, `https`, `mailto` and `notecove` protocols; anything else is removed. The composers (desktop and iOS) and the CLI input path all use the same sanitizer.

## Images

Comment images are ordinary attachments of the parent note or task, referenced by a `notecoveImage` node inside `contentJson`. There is no separate comment attachment store. Consequences:

- Desktop `ImageCleanupManager` is a mark-and-sweep GC and must count references in comment `contentJson` (threads and replies, notes and tasks) as well as note bodies, or comment-only images are deleted after the grace period.
- Deleting a comment does not delete its image immediately; GC reclaims it later.
- iOS has no equivalent image GC.

## CLI

- Input: `--format markdown|prosemirror` on `comments add` and `comments reply` (markdown is the default).
- Output: `content` is always markdown. `contentJson` is opt-in with `--fields contentJson` (null for legacy comments), per `ADR/integration/cli-json-output-conventions.md`.

## Composers

- **Desktop:** TipTap `CommentEditor` (React). Enter inserts a paragraph, Shift+Enter a line break, Cmd/Ctrl+Enter posts, Escape cancels or closes an open autocomplete. Triggers: `@` mention, `:` emoji, `[[` note link, `[[T:` task link.
- **iOS:** a standalone TipTap editor with no Yjs, built from `packages/shared/src/ios-editor/comment-composer.ts` into `ios-comment-composer-bundle.js` by `pnpm --filter @notecove/shared build:ios-editor`. It runs in a `WKWebView` (`CommentComposerView`). Swift drives it through `NoteCoveCommentComposer.*` and receives `commentComposerReady` / `commentComposerState` messages. The toolbar and the suggestion chips for mentions, emoji, notes and tasks are native SwiftUI, so they are accessible and Dynamic Type aware; the web view only edits the document. A comment with no visible text and no image is empty and cannot be submitted.
- Typing a completed `:shortcode:` in a comment converts it to the Unicode emoji (unlike task titles, see `emoji-system.md`, which store the shortcode); the stored comment therefore contains the emoji character.
- iOS rendering is native (`RichCommentRenderer`), not a web view. Each open composer is one `WKWebView`; memory with many simultaneously open reply composers has not been measured.

## Testing

- Shared: `rich-content.test.ts`, `rich-content.property.test.ts`, `ios-editor/__tests__/comment-composer.test.ts`
- Desktop: `comment-rich-content.test.ts`, `migration-v53.test.ts`, CLI comment tests, Playwright and axe for the panels
- iOS: `RichCommentRendererTests`, `CommentComposerModelTests`, `CommentSuggestionTests`, `AccessibilityAuditComposerTests` (see `ADR/testing/accessibility.md`)
