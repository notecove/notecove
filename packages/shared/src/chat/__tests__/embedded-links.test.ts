/**
 * Tests for send-time embedded-link scanning (gh#131 Phase 3).
 */

import { scanEmbeddedLinks } from '../embedded-links.js';

const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f'; // 26 chars
const BASE32_ID_2 = 'abcdefghjkmnpqrstvwxyz012a'; // 26 chars, distinct

describe('scanEmbeddedLinks', () => {
  it('returns an empty array for plain text with no links', () => {
    expect(scanEmbeddedLinks('just some chat message text')).toEqual([]);
  });

  it('scans a task link', () => {
    const text = `see [[T:${BASE32_ID}|Fix login bug]]`;
    expect(scanEmbeddedLinks(text)).toEqual([
      { itemType: 'task', itemId: BASE32_ID, label: 'Fix login bug' },
    ]);
  });

  it('scans a folder link', () => {
    const text = `see [[F:${BASE32_ID}|Invoices]]`;
    expect(scanEmbeddedLinks(text)).toEqual([
      { itemType: 'folder', itemId: BASE32_ID, label: 'Invoices' },
    ]);
  });

  it('scans a bare note link', () => {
    const text = `see [[${BASE32_ID}|My Note]]`;
    expect(scanEmbeddedLinks(text)).toEqual([
      { itemType: 'note', itemId: BASE32_ID, label: 'My Note' },
    ]);
  });

  it('scans mixed link types in one message, preserving first-seen order', () => {
    const text = `[[${BASE32_ID}|Note]] and [[T:${BASE32_ID_2}|Task]] and [[F:${BASE32_ID}|Folder]]`;
    const result = scanEmbeddedLinks(text);
    expect(result).toEqual([
      { itemType: 'task', itemId: BASE32_ID_2, label: 'Task' },
      { itemType: 'folder', itemId: BASE32_ID, label: 'Folder' },
      { itemType: 'note', itemId: BASE32_ID, label: 'Note' },
    ]);
  });

  it('deduplicates the same item referenced twice', () => {
    const text = `[[T:${BASE32_ID}|Task]] and again [[T:${BASE32_ID}|Same task]]`;
    expect(scanEmbeddedLinks(text)).toEqual([
      { itemType: 'task', itemId: BASE32_ID, label: 'Task' },
    ]);
  });

  it('does not conflate a note and a task that share the same ID', () => {
    const text = `[[${BASE32_ID}|Note]] and [[T:${BASE32_ID}|Task]]`;
    const result = scanEmbeddedLinks(text);
    expect(result).toHaveLength(2);
    expect(result).toContainEqual({ itemType: 'note', itemId: BASE32_ID, label: 'Note' });
    expect(result).toContainEqual({ itemType: 'task', itemId: BASE32_ID, label: 'Task' });
  });

  it('returns an empty array for empty/null-ish input', () => {
    expect(scanEmbeddedLinks('')).toEqual([]);
  });
});
