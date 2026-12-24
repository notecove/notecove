import {
  extractFrontmatter,
  generateFrontmatter,
  type FrontmatterMetadata,
} from '../frontmatter.js';

describe('extractFrontmatter', () => {
  it('should extract valid frontmatter with all fields', () => {
    const markdown = `---
pinned: true
created: 1705334400000
modified: 1705420800000
folder: /Work/Projects/NoteCove
---

# Note Title

Content here`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({
      pinned: true,
      created: 1705334400000,
      modified: 1705420800000,
      folder: '/Work/Projects/NoteCove',
    });
    expect(result.content).toBe('# Note Title\n\nContent here');
  });

  it('should extract frontmatter with only some fields', () => {
    const markdown = `---
pinned: true
folder: /Work
---

Content`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({
      pinned: true,
      folder: '/Work',
    });
    expect(result.content).toBe('Content');
  });

  it('should handle null folder value', () => {
    const markdown = `---
folder: null
pinned: false
---

Content`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({
      pinned: false,
      folder: null,
    });
  });

  it('should return no frontmatter when missing', () => {
    const markdown = '# Note Title\n\nContent here';

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(false);
    expect(result.metadata).toBeNull();
    expect(result.content).toBe(markdown);
  });

  it('should handle frontmatter with --- in the middle of document', () => {
    const markdown = `# Title

---
not: frontmatter
---

Content`;

    const result = extractFrontmatter(markdown);

    // Should not match because frontmatter must be at the very start
    expect(result.hasFrontmatter).toBe(false);
    expect(result.metadata).toBeNull();
    expect(result.content).toBe(markdown);
  });

  it('should ignore invalid field types', () => {
    const markdown = `---
pinned: "not a boolean"
created: "not a number"
modified: NaN
folder: 123
---

Content`;

    const result = extractFrontmatter(markdown);

    // Should parse but ignore invalid fields
    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({});
    expect(result.content).toBe('Content');
  });

  it('should handle invalid YAML syntax gracefully', () => {
    const markdown = `---
pinned: true
  invalid indentation:
created: 123
---

Content`;

    const result = extractFrontmatter(markdown);

    // Should treat as no frontmatter when YAML is invalid
    expect(result.hasFrontmatter).toBe(false);
    expect(result.metadata).toBeNull();
    expect(result.content).toBe(markdown);
  });

  it('should handle empty frontmatter', () => {
    const markdown = `---
---

Content`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({});
    expect(result.content).toBe('Content');
  });

  it('should handle empty string input', () => {
    const result = extractFrontmatter('');

    expect(result.hasFrontmatter).toBe(false);
    expect(result.metadata).toBeNull();
    expect(result.content).toBe('');
  });

  it('should handle null/undefined input', () => {
    const result1 = extractFrontmatter(null as unknown as string);
    const result2 = extractFrontmatter(undefined as unknown as string);

    expect(result1.hasFrontmatter).toBe(false);
    expect(result1.metadata).toBeNull();
    expect(result1.content).toBe('');

    expect(result2.hasFrontmatter).toBe(false);
    expect(result2.metadata).toBeNull();
    expect(result2.content).toBe('');
  });

  it('should handle CRLF line endings', () => {
    const markdown = `---\r\npinned: true\r\ncreated: 1234567890\r\n---\r\n\r\nContent`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual({
      pinned: true,
      created: 1234567890,
    });
    expect(result.content).toBe('Content');
  });

  it('should preserve content exactly after frontmatter', () => {
    const markdown = `---
pinned: true
---

# Title

- List item
- Another item

Code:
\`\`\`javascript
console.log('hello');
\`\`\`
`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.content).toBe(`# Title

- List item
- Another item

Code:
\`\`\`javascript
console.log('hello');
\`\`\`
`);
  });

  it('should ignore unknown fields in frontmatter', () => {
    const markdown = `---
pinned: true
customField: "ignored"
anotherField: 123
folder: /Work
---

Content`;

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    // Only known fields should be extracted
    expect(result.metadata).toEqual({
      pinned: true,
      folder: '/Work',
    });
  });
});

describe('generateFrontmatter', () => {
  it('should generate frontmatter with all fields', () => {
    const metadata: FrontmatterMetadata = {
      pinned: true,
      created: 1705334400000,
      modified: 1705420800000,
      folder: '/Work/Projects/NoteCove',
    };

    const frontmatter = generateFrontmatter(metadata);

    expect(frontmatter).toBe(`---
created: 1705334400000
folder: /Work/Projects/NoteCove
modified: 1705420800000
pinned: true
---
`);
  });

  it('should generate frontmatter with only some fields', () => {
    const metadata: FrontmatterMetadata = {
      pinned: true,
      folder: '/Work',
    };

    const frontmatter = generateFrontmatter(metadata);

    expect(frontmatter).toBe(`---
folder: /Work
pinned: true
---
`);
  });

  it('should handle null folder value', () => {
    const metadata: FrontmatterMetadata = {
      pinned: false,
      folder: null,
    };

    const frontmatter = generateFrontmatter(metadata);

    expect(frontmatter).toBe(`---
folder: null
pinned: false
---
`);
  });

  it('should return empty string for empty metadata', () => {
    const metadata: FrontmatterMetadata = {};

    const frontmatter = generateFrontmatter(metadata);

    expect(frontmatter).toBe('');
  });

  it('should generate valid YAML that can be parsed back', () => {
    const metadata: FrontmatterMetadata = {
      pinned: true,
      created: 1705334400000,
      modified: 1705420800000,
      folder: '/Work/Projects/NoteCove',
    };

    const frontmatter = generateFrontmatter(metadata);
    const markdown = frontmatter + '\n# Note Title\n\nContent';

    const result = extractFrontmatter(markdown);

    expect(result.hasFrontmatter).toBe(true);
    expect(result.metadata).toEqual(metadata);
  });

  it('should handle special characters in folder path', () => {
    const metadata: FrontmatterMetadata = {
      folder: "/Work/Project's Files/NoteCove (2024)",
    };

    const frontmatter = generateFrontmatter(metadata);

    // Should be properly quoted in YAML
    expect(frontmatter).toContain('folder:');

    // Verify it can be parsed back
    const markdown = frontmatter + 'Content';
    const result = extractFrontmatter(markdown);
    expect(result.metadata?.folder).toBe("/Work/Project's Files/NoteCove (2024)");
  });

  it('should sort keys alphabetically', () => {
    const metadata: FrontmatterMetadata = {
      folder: '/Work',
      pinned: true,
      modified: 1705420800000,
      created: 1705334400000,
    };

    const frontmatter = generateFrontmatter(metadata);
    const lines = frontmatter.split('\n');

    // Keys should be in alphabetical order
    expect(lines[1]).toContain('created:');
    expect(lines[2]).toContain('folder:');
    expect(lines[3]).toContain('modified:');
    expect(lines[4]).toContain('pinned:');
  });
});

describe('round-trip tests', () => {
  it('should preserve metadata through extract -> generate cycle', () => {
    const original: FrontmatterMetadata = {
      pinned: true,
      created: 1705334400000,
      modified: 1705420800000,
      folder: '/Work/Projects/NoteCove',
    };

    const frontmatter = generateFrontmatter(original);
    const markdown = frontmatter + '\n# Title\n\nContent';
    const extracted = extractFrontmatter(markdown);

    expect(extracted.metadata).toEqual(original);
  });

  it('should preserve content through extract -> generate cycle', () => {
    const metadata: FrontmatterMetadata = { pinned: true };
    const content = '# Title\n\n- List\n- Items\n\n```code```';

    const frontmatter = generateFrontmatter(metadata);
    const markdown = frontmatter + '\n' + content;
    const extracted = extractFrontmatter(markdown);

    expect(extracted.content).toBe(content);
  });
});
