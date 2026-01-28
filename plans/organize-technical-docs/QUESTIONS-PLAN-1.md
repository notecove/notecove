# Plan Questions - Round 1

## Critical Ordering Issue

### Issue: Website references before deletion

**Problem**: The current plan deletes `website/technical_documents/` in Step 6, but doesn't check website build until Step 11. If the website references these files, we'll break it and only find out after deletion.

**What I found**: The website has an `index.md` in technical_documents that likely links to these docs. The website may also have:

- Navigation/sidebar entries in `.vitepress/config.ts`
- Links from other markdown pages
- References in the documentation structure

**Proposed solution**:

1. Before Step 6 (deletion), add steps to:
   - Grep for references to `technical_documents/` in website files
   - Check VitePress config for navigation entries
   - Update website to remove all references
   - Verify website builds WITHOUT the technical_documents directory
2. Only THEN proceed with Step 6 (deletion)
3. Step 11 becomes a final verification

**Question**: Should I reorder the plan to include these website update steps before deletion? This would make Steps 10-11 happen earlier, with additional substeps for updating website content.

## Alternative Approach

Instead of the above, we could:

1. Move all ADR files first (Steps 1-5)
2. Create ADR README (Step 7)
3. Check website references (new step)
4. Update website (new step)
5. Verify website builds (Step 11, moved earlier)
6. Delete old files (Step 6, moved later)
7. CLAUDE.md and /feature updates (Steps 8-9)
8. Final verification (Step 12)

Which approach do you prefer?
