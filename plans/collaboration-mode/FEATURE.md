# Feature: Collaboration Mode (Author/Editor Workflow)

## Vision

Notecove becomes a collaborative writing environment where authors can work with editors - human or AI - using an async review workflow similar to code review but designed for prose.

**The core insight**: Whether your "editor" is Claude, a human colleague, or a professional editor, the workflow is the same:

1. Author writes, drops comments/questions on areas needing attention
2. Author requests review
3. Editor responds: replies to comments, suggests edits, discusses in chat
4. Author accepts/rejects/iterates
5. Repeat until done

**Two framings for the same mechanics**:

- **For developers**: "Code review for prose"
- **For writers**: "Author/editor workflow"

| Dev Term          | Writer Term       |
| ----------------- | ----------------- |
| PR                | Draft             |
| Reviewer          | Editor            |
| Review comments   | Editorial notes   |
| Suggested changes | Track changes     |
| Approve/Merge     | Accept & finalize |
| Request changes   | Revisions needed  |

**The AI angle**: AI as first-pass editor - catches the obvious stuff (grammar, clarity, consistency), so the human editor can focus on the high-value work (voice, structure, argument).

---

## Core Components

### 1. Suggested Edits (Track Changes)

A new editing mode that captures changes as reviewable suggestions rather than direct edits.

**Mode dropdown**: `Editing | Suggesting | Viewing`

**In Suggesting mode**:

- Insertions highlighted (e.g., green background)
- Deletions shown as strikethrough (e.g., red)
- Each suggestion has: author, timestamp, can be accepted/rejected
- Bulk actions: "Accept All", "Reject All"

**Technical approach**:

- New ProseMirror mark type: `suggestionMark`
- Attributes: `{suggestionId, type: 'insert'|'delete'|'replace', authorId, authorName, created}`
- Mode state stored in editor context
- UI for accept/reject inline and in a suggestions panel

---

### 2. Collaboration Session

A container that links a note to a review conversation.

**Session contains**:

- Target note ID
- Participants (AI models, human users)
- Chat messages (the discussion thread)
- Attached reference documents
- Status: `active | resolved | archived`
- Version anchor: "session started at version X"

**For AI collaborators**: Session is API-backed, persisted for history

**For human collaborators**: Session is a CRDT document that syncs like any other

**Session as CRDT structure**:

```
CollaborationSession (Y.Doc)
├── Y.Map 'metadata'
│   ├── id, targetNoteId, status, created, modified
│   └── versionAnchor (snapshot reference)
├── Y.Array 'participants'
│   └── {type: 'ai'|'human', id, name, provider?}
├── Y.Array 'messages'
│   └── {id, authorId, content, timestamp, type: 'chat'|'system'}
├── Y.Array 'attachments'
│   └── {type: 'note'|'markdown'|'pdf', id/path, title}
└── Y.Map 'aiConfig' (for AI sessions)
    └── provider, model, apiKeyRef, systemPrompt
```

---

### 3. Note Export Format (for AI Context)

A structured format that captures the full richness of a note for AI consumption.

**Export includes**:

- Note content (ProseMirror JSONContent)
- All comment threads with replies
- Metadata (title, id, timestamps)
- Schema version (for forward compatibility)

**Format**:

```json
{
  "schemaVersion": "1.0",
  "note": {
    "id": "uuid",
    "title": "Note Title",
    "content": {
      /* ProseMirror JSONContent */
    },
    "metadata": {
      "created": 1704500000000,
      "modified": 1704500000000
    }
  },
  "commentThreads": {
    "threadId1": {
      "originalText": "the commented text",
      "content": "The actual comment",
      "authorId": "user-id",
      "authorName": "Drew",
      "created": 1704500000000,
      "resolved": false,
      "replies": [
        {
          "id": "reply-id",
          "content": "A reply",
          "authorId": "...",
          "authorName": "...",
          "created": 1704500000000
        }
      ]
    }
  }
}
```

**Human-readable rendering option**: For debugging/review, render as annotated markdown with comment references.

---

### 4. AI Response Import

Parse AI responses and apply them to the note and session.

**AI response structure** (what we ask AI to return):

```json
{
  "commentReplies": [{ "threadId": "...", "content": "My reply to this comment" }],
  "suggestedEdits": [
    {
      "anchorText": "original text to find",
      "replacement": "suggested replacement",
      "explanation": "Why I'm suggesting this"
    }
  ],
  "chatMessage": "General explanation or discussion points"
}
```

**Import process**:

1. Parse AI response (handle slight format deviations gracefully)
2. Match comment replies to threads by threadId
3. Apply suggested edits:
   - Find anchor text in document
   - Create suggestion marks (not direct edits)
   - Handle multiple matches / no matches gracefully
4. Add chat message to session
5. Present review UI: "AI suggested X edits, replied to Y comments"

---

### 5. Collaborator Abstraction

A common interface regardless of collaborator type.

**Interface**:

```typescript
interface Collaborator {
  type: 'ai' | 'human';
  id: string;
  name: string;

  // For AI
  provider?: 'claude' | 'openai' | 'ollama' | 'custom';
  model?: string;

  // For human
  profileId?: string;
}

interface CollaboratorProvider {
  sendForReview(context: ReviewContext): Promise<ReviewResponse>;
  streamResponse?(context: ReviewContext): AsyncIterable<ReviewChunk>;
  isAvailable(): Promise<boolean>;
}
```

**Provider implementations**:

- **Claude**: Via API or MCP (Model Context Protocol)
- **OpenAI**: Via API
- **Ollama**: Local API for privacy-conscious users
- **Human**: Via CRDT sync (async, no immediate response)

**User configuration**:

- Settings panel for API keys (stored securely)
- Default provider/model selection
- Per-session override option

---

### 6. Reference Materials

Attach context documents to a collaboration session.

**Supported types**:

- Other Notecove notes (use same export format)
- Markdown files (parse and include)
- PDF files (extract text, possibly images)

**For AI**: Included in context window with clear delineation

**For humans**: Available as linked references to browse

**Attachment metadata**:

```typescript
interface Attachment {
  type: 'note' | 'markdown' | 'pdf';
  id?: string; // For notes
  path?: string; // For files
  title: string;
  content?: string; // Extracted/converted content
  includeInAIContext: boolean;
}
```

---

### 7. Session Persistence & History

All collaboration sessions are persisted and retrievable.

**Session lifecycle**:

- `active`: Currently in use
- `resolved`: Completed, read-only but can be resumed
- `archived`: Hidden from default views, still accessible

**Retrieval options**:

- By note: "Show all sessions for this note"
- By participant: "Sessions with Claude", "Sessions with Editor Jane"
- By date range
- By status
- Full-text search of chat content

**Session record includes**:

- Full chat history
- All suggested edits (with accept/reject status)
- Comment threads at time of session
- Version anchors (start and end)

**Resume capability**: Reopen a resolved session to continue discussion with full context preserved.

**AI context from history**: Option to include "learnings" from prior sessions when starting new review.

---

### 8. Document History & Versioning

Replace the current minimal history with a comprehensive version system.

#### Version Timeline

- Visual history of document evolution
- Shows: auto-snapshots, manual tags, collaboration sessions
- Navigate to any point: view read-only or restore
- Diff view: compare any two versions

#### Fork Handling

When offline edits create divergent histories:

- Visualize both branches
- "Your version" vs "Their version" comparison
- Resolution options:
  - Keep mine
  - Keep theirs
  - Manual merge (view both, pick pieces)
  - View reconstructed doc from either fork

#### Named Versions (Tags)

- User can tag any point: "sent-to-editor", "v1-draft", "approved-final"
- Tags appear in timeline, searchable
- Quick restore to tagged version
- Prevents: `mydoc-final-v2-REAL-final-USE-THIS.docx`

#### Collaboration Session Links

- Each session records version anchor
- Comments/suggestions tied to that version
- Visual indicator if doc changed since session started
- Can diff: "current" vs "version when review started"

#### Auto-snapshots

Automatic snapshots at:

- Before accepting bulk suggestions
- When collaboration session starts/ends
- Periodic interval (configurable)
- On export

---

### 9. Document Diffing Engine

The foundational capability that powers versioning, suggestions, and collaboration.

#### What Gets Diffed

- Text content changes (insertions, deletions, replacements)
- Structural changes (paragraph split/merge, list conversion)
- Formatting changes (marks: bold, italic, etc.)
- Block-level changes (heading level, code block language)
- Comment additions/removals

#### Diff Granularity Levels

- **Character-level**: "changed 'color' to 'colour'"
- **Word-level**: Better for prose readability (default)
- **Block-level**: "moved paragraph 3 to position 1"
- **Semantic**: "converted bullet list to numbered list"

#### Diff Output Formats

- **Visual inline**: Strikethrough deletions, highlighted insertions
- **Visual side-by-side**: Two columns, aligned
- **Structured JSON**: For programmatic use (AI parsing, patches)
- **Summary**: "3 paragraphs changed, 2 added, 1 removed"

#### Technical Approach (to be determined)

1. **ProseMirror JSON diff**: Compare tree structures
2. **Text diff + rehydrate**: Convert to plaintext, diff, map back
3. **Yjs-native**: Use update history
4. **Hybrid**: Text diff for content, separate pass for structure

#### Diff Visualization in Editor

- Toggle: "Show changes" mode
- Color coding configurable
- Gutter markers for changed blocks
- Navigation: "Next change" / "Previous change"
- Collapse unchanged sections

---

### 10. Portable Export/Import (Async Collaboration)

For working with people outside the Notecove ecosystem.

#### Export Package

Self-contained bundle with:

- Document content (multiple formats)
- Comments with thread structure
- Version anchor
- Metadata for re-import matching
- Optional: embedded images/attachments

#### Export Formats

| Format             | Fidelity  | Best For                |
| ------------------ | --------- | ----------------------- |
| `.notecove` (JSON) | 100%      | Notecove-to-Notecove    |
| Markdown + sidecar | ~80%      | Technical collaborators |
| HTML bundle        | View-only | Sharing for review      |
| Word .docx         | ~70%      | Traditional editors     |
| PDF                | View-only | Final sign-off          |

#### Import: Absorbing Changes

When collaborator returns modified document:

1. **Match to original**: Use embedded note ID + version
2. **Diff against export point**: Detect changes
3. **Convert to suggestions**: Their edits become suggested changes
4. **Import comments**: New → new threads, replies → thread replies
5. **Conflict check**: Three-way merge if local changes exist
6. **Review UI**: Preview before applying

#### Round-Trip Workflow

1. Export: "Export for External Review..."
   - Choose format, what to include
   - Optional: "Include reviewer instructions"
2. Send via email/file share
3. Collaborator reviews in their tool
4. Receive back modified document
5. Import: "Import External Review..."
   - Auto-detect format, match to note
   - Preview changes
   - Import as suggestions (default)

---

## UX Flows

### Flow A: AI Review

1. Author writes note, drops comments like "Is this clear?" or "Help me rephrase"
2. Author attaches reference docs if needed
3. Author clicks "Request AI Review" (or `Cmd+Shift+R`)
4. Loading state while AI processes
5. AI returns: comment replies appear in threads, suggested edits appear inline, chat explanation in panel
6. Author reviews:
   - Accept/reject suggestions individually or in bulk
   - Reply to AI comments for clarification
   - Iterate as needed
7. Session auto-saved to history

### Flow B: Human Review

1. Author writes note, drops comments for editor
2. Author clicks "Share for Review"
3. Choose collaborator (existing contact or invite new)
4. Editor receives notification/link
5. Editor opens session, sees note + comments
6. Editor replies, makes suggested edits, chats
7. Author gets notified of activity
8. Back-and-forth until resolved
9. Author marks session resolved

### Flow C: AI + Human (Hybrid)

1. Author requests AI review first (quick turnaround)
2. Author accepts/rejects AI suggestions
3. Author shares with human editor: "AI already did a pass"
4. Human editor reviews, sees what AI suggested
5. Human focuses on higher-level concerns

### Flow D: Async Export/Import

1. Author clicks "Export for External Review"
2. Chooses format (Word for traditional editor)
3. Sends file via email
4. Editor works in Word with track changes
5. Editor returns file
6. Author clicks "Import External Review"
7. Changes appear as suggestions
8. Author accepts/rejects

---

## Phasing

### Phase 1: Foundation

**Goal**: Prove the format works with manual workflow

- [ ] Suggested edits mark type in TipTap
- [ ] Edit mode dropdown (Editing | Suggesting | Viewing)
- [ ] Accept/reject individual suggestions
- [ ] Note + comments export format (JSON)
- [ ] Manual workflow: export → Claude → manually apply responses

### Phase 2: AI Integration

**Goal**: Seamless AI collaboration

- [ ] Collaboration session data structure
- [ ] AI chat panel UI
- [ ] AI provider abstraction + Claude implementation
- [ ] API key configuration
- [ ] Automatic import of AI responses
- [ ] "Request AI Review" button/shortcut
- [ ] Session persistence (basic)

### Phase 3: Document Diffing & History

**Goal**: Proper version control for prose

- [ ] Diffing engine (likely hybrid approach)
- [ ] Visual diff view (inline and side-by-side)
- [ ] Version timeline UI
- [ ] Named versions (tags)
- [ ] Auto-snapshots at key moments
- [ ] Fork detection and resolution UI

### Phase 4: Human Collaboration

**Goal**: Work with human editors in Notecove

- [ ] Collaboration session as CRDT doc
- [ ] Invite/share flow
- [ ] Presence indicators
- [ ] Notifications
- [ ] Session history browsing

### Phase 5: Portable Export/Import

**Goal**: Work with editors outside Notecove

- [ ] Export to Markdown + sidecar
- [ ] Export to Word .docx (if feasible)
- [ ] Import and diff against original
- [ ] Convert external changes to suggestions
- [ ] Three-way merge for conflicts

### Phase 6: Polish & Extend

**Goal**: Production-ready, multi-provider

- [ ] OpenAI provider
- [ ] Ollama provider (local/private)
- [ ] Reference doc attachments (PDF extraction)
- [ ] Session templates
- [ ] Bulk operations across sessions
- [ ] Analytics (optional): review turnaround times, acceptance rates

---

## Open Questions

### Technical

1. **Suggested edit anchoring**: Use Yjs RelativePosition like comments? Or character offsets?
2. **AI response format**: How strictly to enforce? Need graceful degradation for malformed responses.
3. **Diff algorithm**: ProseMirror JSON diff vs text diff vs hybrid? Needs prototyping.
4. **Move detection**: Detecting moved paragraphs vs delete+insert is hard - how much effort?
5. **Three-way diff**: For fork resolution, algorithm choice matters.
6. **Session storage**: Separate CRDT docs per session? Or embedded in note doc?
7. **Word format complexity**: Is .docx round-trip worth the implementation cost?

### Product

8. **Conflict in suggestions**: If AI and human both suggest edits to same text, how to present?
9. **History retention**: Keep forever? User-configurable pruning?
10. **Session summary**: Auto-generate summary when resolved? (AI could do this)
11. **Privacy/consent**: User consent flow before sending note content to AI providers?
12. **Offline AI priority**: How important is Ollama/local AI vs cloud providers?
13. **Comment format in markdown export**: What convention? `<!-- comment -->`, footnotes, custom?
14. **Identity in exports**: When external editor adds comments, how to attribute?

### UX

15. **Formatting-only changes**: Show in diff? Often noise - maybe separate toggle.
16. **Diff performance**: Large docs with many changes - progressive/lazy loading?
17. **Session discovery**: How do users find/browse collaboration history? Dedicated view?
18. **AI personality**: Should users be able to customize AI reviewer style? (formal, casual, harsh, gentle)

---

## Related Existing Code

- **Comments system**: `packages/shared/src/comments/` - types, CRDT storage
- **Note CRDT**: `packages/shared/src/crdt/note-doc.ts` - Y.Doc structure
- **TipTap extensions**: `packages/desktop/src/renderer/src/components/EditorPanel/extensions/`
- **Markdown export**: `packages/desktop/src/renderer/src/utils/markdown-export.ts`
- **JSON viewer**: `packages/desktop/src/main/ipc/handlers/window-handlers.ts` - current "Copy JSON" feature

---

## Success Metrics

- Time from "request review" to "review complete" (AI should be < 30s)
- Suggestion acceptance rate (are AI suggestions useful?)
- Session completion rate (do users finish reviews?)
- Repeat usage (do users come back to the feature?)
- Export/import round-trip success rate
