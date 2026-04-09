/**
 * Database Search Tests
 *
 * Tests for FTS5 full-text search functionality.
 * Extracted from database.test.ts for modularity.
 */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
  type EntityId,
} from './test-utils';

describe('SqliteDatabase - Search', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('FTS5 full-text search', () => {
    beforeEach(async () => {
      // Insert test notes
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          title: 'JavaScript Tutorial',
          contentPreview: 'Learn JavaScript basics',
          contentText: 'Learn JavaScript basics including variables, functions, and objects',
        })
      );

      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as EntityId,
          title: 'TypeScript Guide',
          contentPreview: 'TypeScript is a superset',
          contentText: 'TypeScript is a superset of JavaScript with static typing',
        })
      );

      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-3' as EntityId,
          title: 'Python Basics',
          contentPreview: 'Python programming language',
          contentText: 'Python is a high-level programming language',
        })
      );
    });

    it('should search notes by content', async () => {
      const results = await ctx.db.searchNotes('JavaScript');
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((r) => r.noteId === 'note-1')).toBe(true);
    });

    it('should search notes by title', async () => {
      const results = await ctx.db.searchNotes('TypeScript');
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((r) => r.noteId === 'note-2')).toBe(true);
    });

    it('should limit search results', async () => {
      const results = await ctx.db.searchNotes('programming OR JavaScript OR TypeScript', 2);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should return results with snippets', async () => {
      const results = await ctx.db.searchNotes('JavaScript');
      expect(results[0]!.snippet).toBeTruthy();
      expect(results[0]!.title).toBeTruthy();
    });

    it('should search for hashtag content without error', async () => {
      // Insert a note with a hashtag
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-hashtag' as EntityId,
          title: 'Note with hashtag',
          contentPreview: 'This note has #work tag',
          contentText: 'This note has #work tag and some other content',
        })
      );

      // Searching for #work should not throw an error
      const results = await ctx.db.searchNotes('#work');
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((r) => r.noteId === 'note-hashtag')).toBe(true);
    });

    it('should not match notes without the # when searching for #hashtag', async () => {
      // Insert a note with just "work" (no hashtag)
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-no-hashtag' as EntityId,
          title: 'Note without hashtag',
          contentPreview: 'This note mentions work without hashtag',
          contentText: 'This note mentions work without hashtag, just the word work',
        })
      );

      // Insert a note with the actual #work hashtag
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-with-hashtag' as EntityId,
          title: 'Note with hashtag',
          contentPreview: 'This note has #work tag',
          contentText: 'This note has #work tag',
        })
      );

      // Searching for #work should only find the note with #work, not just "work"
      const results = await ctx.db.searchNotes('#work');
      expect(results.some((r) => r.noteId === 'note-with-hashtag')).toBe(true);
      expect(results.some((r) => r.noteId === 'note-no-hashtag')).toBe(false);
    });

    it('should reindex notes and report progress', async () => {
      // Insert some notes
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-reindex-1' as EntityId,
          title: 'Reindex Test 1',
          contentPreview: 'Note with #project tag',
          contentText: 'Note with #project tag for reindex testing',
        })
      );

      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-reindex-2' as EntityId,
          title: 'Reindex Test 2',
          contentPreview: 'Another note with project word',
          contentText: 'Another note with project word but no hashtag',
        })
      );

      // Track progress calls
      const progressCalls: { current: number; total: number }[] = [];
      await ctx.db.reindexNotes((current, total) => {
        progressCalls.push({ current, total });
      });

      // Should have made progress calls for each note
      expect(progressCalls.length).toBeGreaterThan(0);
      const lastCall = progressCalls[progressCalls.length - 1];
      expect(lastCall?.current).toBe(lastCall?.total);

      // After reindex, hashtag search should work correctly
      const results = await ctx.db.searchNotes('#project');
      expect(results.some((r) => r.noteId === 'note-reindex-1')).toBe(true);
      expect(results.some((r) => r.noteId === 'note-reindex-2')).toBe(false);
    });

    describe('special character handling', () => {
      it('should search for slash commands and only match notes with the slash', async () => {
        // Insert note with /feature (slash command)
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-slash' as EntityId,
            title: 'Slash Command',
            contentPreview: 'Use the /feature command',
            contentText: 'Use the /feature command to enable features',
          })
        );

        // Insert note with just "feature" (no slash)
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-no-slash' as EntityId,
            title: 'Feature Discussion',
            contentPreview: 'This feature is great',
            contentText: 'This feature is great for productivity',
          })
        );

        // Searching for /feature should only find the note with /feature
        const results = await ctx.db.searchNotes('/feature');
        expect(results.some((r) => r.noteId === 'note-slash')).toBe(true);
        expect(results.some((r) => r.noteId === 'note-no-slash')).toBe(false);
      });

      it('should search for version numbers with periods', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-version' as EntityId,
            title: 'Release Notes',
            contentPreview: 'Version v1.0.2 released',
            contentText: 'Version v1.0.2 released with bug fixes',
          })
        );

        const results = await ctx.db.searchNotes('v1.0.2');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-version')).toBe(true);
      });

      it('should search for hyphenated terms', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-hyphen' as EntityId,
            title: 'Code Style',
            contentPreview: 'Use kebab-case naming',
            contentText: 'Use kebab-case naming for CSS classes',
          })
        );

        const results = await ctx.db.searchNotes('kebab-case');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-hyphen')).toBe(true);
      });

      it('should search for C++ without error', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-cpp' as EntityId,
            title: 'Programming Languages',
            contentPreview: 'Learn C++ basics',
            contentText: 'Learn C++ basics for game development',
          })
        );

        const results = await ctx.db.searchNotes('C++');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-cpp')).toBe(true);
      });

      it('should search for email addresses', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-email' as EntityId,
            title: 'Contact Info',
            contentPreview: 'Contact user@example.com',
            contentText: 'Contact user@example.com for support',
          })
        );

        const results = await ctx.db.searchNotes('user@example.com');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-email')).toBe(true);
      });

      it('should support prefix matching for special char terms', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-v1' as EntityId,
            title: 'Version v1.0.2',
            contentPreview: 'v1.0.2 release',
            contentText: 'v1.0.2 release notes',
          })
        );

        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-v1-beta' as EntityId,
            title: 'Version v1.0.2-beta',
            contentPreview: 'v1.0.2-beta release',
            contentText: 'v1.0.2-beta pre-release notes',
          })
        );

        // Search for v1.0.2 should find both (prefix matching)
        const results = await ctx.db.searchNotes('v1.0.2');
        expect(results.some((r) => r.noteId === 'note-v1')).toBe(true);
        expect(results.some((r) => r.noteId === 'note-v1-beta')).toBe(true);
      });

      it('should support exact match with user-provided quotes', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-exact' as EntityId,
            title: 'Exact Match Test',
            contentPreview: 'The exact phrase here',
            contentText: 'The exact phrase here is important',
          })
        );

        // User-provided quotes should work for exact phrase matching
        const results = await ctx.db.searchNotes('"exact phrase"');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-exact')).toBe(true);
      });

      it('should handle mixed queries with special and normal terms', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-mixed' as EntityId,
            title: 'Mixed Content',
            contentPreview: 'The /feature command works',
            contentText: 'The /feature command works in the terminal',
          })
        );

        const results = await ctx.db.searchNotes('the /feature command');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-mixed')).toBe(true);
      });

      it('should preserve user wildcard when term contains asterisk', async () => {
        await ctx.db.upsertNote(
          createTestNote({
            id: 'note-wildcard' as EntityId,
            title: 'Wildcard Test',
            contentPreview: 'Testing wildcards',
            contentText: 'Testing wildcards in search queries',
          })
        );

        // User typing wild* should get prefix matching
        const results = await ctx.db.searchNotes('wild*');
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((r) => r.noteId === 'note-wildcard')).toBe(true);
      });
    });
  });
});
