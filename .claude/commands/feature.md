# Feature Implementation Workflow

**Task:** $ARGUMENTS

---

## Setup

1. Derive a kebab-case slug from the task description (e.g., "rename an SD" → `rename-sd`)
2. Create and checkout git branch: `{slug}`
3. Create directory: `plans/{slug}/`
4. **Save the original prompt** to `plans/{slug}/PROMPT.md` (the exact $ARGUMENTS text)

---

## Phase 1: Analysis & Questions

Your task is NOT to implement yet, but to fully understand and prepare.

**Responsibilities:**

- Analyze and understand the existing codebase thoroughly
- Determine exactly how this feature integrates, including dependencies, structure, edge cases (within reason), and constraints
- Clearly identify anything unclear or ambiguous in the description or current implementation
- Write all questions or ambiguities to `plans/{slug}/QUESTIONS-1.md`

**Design Document Identification:**

Identify which design documents are relevant to this feature. Check:

- `ADR/` directory - Architecture Decision Records and implementation tenets
- `website/technical_documents/` - Technical specifications
- Other design docs mentioned in CLAUDE.md or the codebase

List relevant documents in QUESTIONS-1.md under a "Relevant Design Documents" section. These will be audited against in Phase 3.

**Website Documentation Check:**

Before planning, check if this feature adds/removes/changes anything in the website's feature documentation (`website/features/`). If so:

- Make "Update website documentation" an explicit item in the plan
- If this is a **new feature**, ask the user: "Should this be added to the feature list on the website? It might not warrant inclusion."
- Remember that feature lists are **per-platform** (desktop, iOS, Android) - features don't automatically apply to all platforms

**ADR Context Check:**

Before planning, check if this feature relates to documented architecture:

- **Storage/CRDT/Sync work**: Read `ADR/storage/` for context on storage format, sync architecture
- **Cross-SD operations**: Read `ADR/architecture/cross-sd-move-state-machine.md`
- **IPC changes**: Read `ADR/integration/ipc-protocol.md`
- **If unsure**: Use Explore subagent to determine which ADRs are relevant
- Note any architectural constraints or patterns that must be followed

**Verification Plan:**

Determine the appropriate verification strategy for this feature. Consult `ADR/testing/README.md` for the full catalog of testing strategies.

Ask the user about feature characteristics to suggest strategies:

1. **Does this feature involve sync/CRDT operations?**
   - Yes → Suggest: multi-instance testing, sloppy-sync, crdt-inspection
   - No → Continue

2. **Does this feature involve cross-machine scenarios?**
   - Yes → Suggest: sloppy-sync (FileSyncSimulator), multi-instance testing
   - No → Continue

3. **Does this feature change storage format or CRDT structure?**
   - Yes → Suggest: crdt-inspection, unit tests for format compliance
   - No → Continue

4. **Is this primarily a UI feature?**
   - Yes → Suggest: e2e-playwright, consider visual regression testing
   - No → Continue

5. **Does this feature affect iOS?**
   - Yes → Suggest: ios-testing (XCTest)
   - No → Continue

After determining applicable strategies, document them in QUESTIONS-1.md under a "Verification Strategy" section. The goal is to **maximize automation** and **minimize manual user verification**.

For each suggested strategy, reference the relevant doc in `ADR/testing/` for implementation patterns.

**Important:**

- Do NOT assume any requirements or scope beyond explicitly described details
- Do NOT implement anything yet - just explore, plan, and ask questions
- This phase is iterative: after user answers QUESTIONS-1.md, you may write QUESTIONS-2.md, etc.
- Continue until all ambiguities are resolved

**⏸ CHECKPOINT**: When you have no more questions, say "No more questions. Say 'continue' for Phase 2"

---

## Phase 2: Plan Creation

Based on the full exchange, produce a markdown plan document (`plans/{slug}/PLAN.md`).

**Requirements for the plan:**

- Include clear, minimal, concise steps
- Track the status of each step using these emojis:
  - 🟩 Done
  - 🟨 In Progress
  - 🟥 To Do
- Include dynamic tracking of overall progress percentage (at top)
- Do NOT add extra scope or unnecessary complexity beyond explicitly clarified details
- Steps should be modular, elegant, minimal, and integrate seamlessly within the existing codebase
- Use TDD: tests are part of the plan and written before the thing they test
- If you make subsidiary plan files, todos files, memory files, etc., link them from PLAN.md
- As subsidiary plans change through implementation, update the top level plan as well
- For EVERY step that changes an interface, service, or component props, add an explicit sub-step: 'Grep for and update all test mocks and fixtures for [changed module]'. List mock update tasks explicitly, don't bundle them into 'fix tests'.

**Priority and Deferral Rules:**

- **You do NOT get to choose** the priority or optionality of items in the plan
- **If you think something should be deferred**, ask the user first:
  - "I'm considering deferring X because Y. Is that acceptable?"
  - If they agree, move the item to a clearly marked "Deferred Items" section with the reason
  - If they disagree, keep it in place at full priority

**Plan Maintenance:**

- **Every step** must end with a sub-item to update plan documents
- Plan documents include:
  - `PLAN.md` - the top-level plan with overall progress
  - `PLAN-PHASE-{N}.md` - detailed phase plans (when the feature is complex enough to warrant them)
- The update sub-item should reflect progress percentage, step statuses, and any deviations from the original plan
- If phase plans exist, update both the phase plan AND the top-level PLAN.md

**Template Example:**

```markdown
# Feature Implementation Plan

**Overall Progress:** `0%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Tasks:

- [ ] 🟥 **Step 1: Setup authentication module**
  - [ ] 🟥 Create authentication service class
  - [ ] 🟥 Implement JWT token handling
  - [ ] 🟥 Update PLAN.md (and PLAN-PHASE-1.md if exists)

- [ ] 🟥 **Step 2: Develop frontend login UI**
  - [ ] 🟥 Design login page component
  - [ ] 🟥 Integrate component with endpoints
  - [ ] 🟥 Update PLAN.md (and PLAN-PHASE-2.md if exists)

- [ ] 🟥 **Step 3: Update website documentation**
  - [ ] 🟥 Update feature docs (if applicable)
  - [ ] 🟥 Update PLAN.md with final status

## Deferred Items

(Items moved here only with user approval)

- None
```

**VERIFICATION.md Template:**

Create `plans/{slug}/VERIFICATION.md` with the verification strategy determined in Phase 1:

```markdown
# Verification Strategy

## Automated Testing

| Strategy   | Tests                                        | Status   |
| ---------- | -------------------------------------------- | -------- |
| Unit Tests | `describe('MyFeature', ...)` in `__tests__/` | 🟥 To Do |
| E2E Tests  | `my-feature.spec.ts`                         | 🟥 To Do |

## Manual Verification

Only include items that CANNOT be automated. For each, explain why automation isn't feasible:

| Check           | Why Manual? | Status |
| --------------- | ----------- | ------ |
| (ideally empty) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
```

**Goal:** The VERIFICATION.md should be mostly automated tests. Manual items should be rare and justified.

**⏸ CHECKPOINT**: When PLAN.md is ready, say "Plan created. Say 'continue' for Phase 3"

---

## Phase 3: Plan Critique

Review the plan in PLAN.md as a staff engineer. Evaluate:

- **Ordering**: Do earlier steps inadvertently rely on later things?
- **Feedback loop**: Which ordering gets us to something we can interactively test sooner?
- **Debug tools**: Do we have debug tools ready when we'll want them if something's not working?
- **Missing items**: Is there something missing that should be asked about?
- **Risk assessment**: Have risks been properly assessed? Should we consider additional tests?
- **TDD compliance**: Are tests written BEFORE implementation in every phase?
  - Each phase should follow RED-GREEN-REFACTOR cycle:
    - RED: Write tests first, verify they FAIL (no implementation yet)
    - GREEN: Implement to make tests PASS
    - REFACTOR: Clean up if needed
  - Implementation steps must NOT appear before test steps
  - Tests must NOT be deferred to end of phase or marked as "write tests after implementation"
  - If tests appear out of order, restructure the phase to follow proper TDD workflow
  - This is MANDATORY - test-after-implementation violates TDD principles

**Design Document Compliance Audit:**

For each design document identified in Phase 1, verify the plan complies:

1. **Re-read the design document(s)** - Don't rely on memory; read them fresh
2. **Check each plan item** - Does it align with the tenets/specifications?
3. **Look for violations** - File naming conventions, directory structures, ID formats, protocols, etc.
4. **Document findings** - Add a "Design Compliance" section to PLAN.md listing:
   - Which documents were checked
   - Any violations found (and how they're addressed in the plan)
   - Confirmation that the plan aligns with each relevant tenet

If violations are found that aren't addressed by the plan, add tasks to fix them or ask the user if they should be deferred.

**Additional requirements:**

- PLAN sections should link to QUESTIONS or other .md files where relevant
- This phase may generate questions - write them to `plans/{slug}/QUESTIONS-PLAN-1.md` (and iterate as needed)

**⏸ CHECKPOINT**: When plan is finalized, say "Plan finalized. Say 'continue' for Phase 4"

---

## Phase 4: Implementation

Now implement precisely as planned, in full.

**Implementation Requirements:**

- Write elegant, minimal, modular code
- Adhere strictly to existing code patterns, conventions, and best practices
- Include clear comments/documentation within the code where needed
- As you complete each step:
  - Update PLAN.md with emoji status and overall progress percentage
  - If PLAN-PHASE-{N}.md exists for this step, update it too
  - Note any deviations from the original plan
- Follow TDD: write failing tests first, then implement to make them pass
- Run ci-runner before any commits

**⏸ CHECKPOINT**: Pause before commits for user approval

---

## Appendix: Platform Feature Tracking

When updating website documentation, remember that features are **platform-specific**:

| Platform | Status      | Feature List Location                            |
| -------- | ----------- | ------------------------------------------------ |
| Desktop  | Active      | `website/features/` (current)                    |
| iOS      | Coming Soon | `website/features/ios/` (create when needed)     |
| Android  | Planned     | `website/features/android/` (create when needed) |

**Important:** When documenting a feature:

- Clearly indicate which platform(s) it applies to
- Don't assume a desktop feature will be available on mobile (or vice versa)
- Update the appropriate platform-specific feature list(s)
