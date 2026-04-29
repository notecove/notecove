/**
 * Embedding Service Tests
 *
 * Tests for section chunking, content hashing, and embedding output shape.
 * Model-dependent tests are separated from pure function tests.
 */

import { chunkIntoSections, computeContentHash, embedText } from '../embedding-service';
import * as transformersMock from '@huggingface/transformers';

jest.mock('electron', () => ({
  app: { isPackaged: false },
}));

describe('embedText — @huggingface/transformers integration', () => {
  it('configures env and calls pipeline with correct args', async () => {
    const mockExtractor = jest.fn().mockResolvedValue({ data: new Float32Array(384) });
    (transformersMock.pipeline as jest.Mock).mockResolvedValue(mockExtractor);

    await embedText('hello world');

    expect(transformersMock.env.allowRemoteModels).toBe(false);
    expect(typeof transformersMock.env.localModelPath).toBe('string');
    expect(transformersMock.pipeline).toHaveBeenCalledWith(
      'feature-extraction',
      'Xenova/all-MiniLM-L6-v2',
      { dtype: 'q8' }
    );
    expect(mockExtractor).toHaveBeenCalledWith('hello world', { pooling: 'mean', normalize: true });
  });
});

describe('EmbeddingService', () => {
  describe('chunkIntoSections', () => {
    it('should return a single section for content without headings', () => {
      const content = 'This is a simple paragraph without any headings.';
      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(1);
      expect(sections[0]!.heading).toBeNull();
      expect(sections[0]!.headingId).toBeNull();
      expect(sections[0]!.sectionIndex).toBe(0);
      expect(sections[0]!.content).toBe(content);
    });

    it('should split on ## headings', () => {
      const content = `Introduction paragraph.

## Getting Started

Some getting started content.

## Advanced Usage

Advanced content here.`;

      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(3);

      expect(sections[0]!.heading).toBeNull();
      expect(sections[0]!.content).toContain('Introduction paragraph.');
      expect(sections[0]!.sectionIndex).toBe(0);

      expect(sections[1]!.heading).toBe('Getting Started');
      expect(sections[1]!.content).toContain('Some getting started content.');
      expect(sections[1]!.sectionIndex).toBe(1);

      expect(sections[2]!.heading).toBe('Advanced Usage');
      expect(sections[2]!.content).toContain('Advanced content here.');
      expect(sections[2]!.sectionIndex).toBe(2);
    });

    it('should generate heading IDs from heading text', () => {
      const content = `## My Cool Heading

Content under heading.`;

      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(1);
      expect(sections[0]!.heading).toBe('My Cool Heading');
      expect(sections[0]!.headingId).toBe('my-cool-heading');
    });

    it('should handle # top-level headings as section boundaries', () => {
      const content = `# Title

Intro text.

## Section One

Section one content.`;

      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(2);
      expect(sections[0]!.heading).toBe('Title');
      expect(sections[0]!.content).toContain('Intro text.');
      expect(sections[1]!.heading).toBe('Section One');
    });

    it('should handle ### sub-headings as section boundaries', () => {
      const content = `## Main Section

Main content.

### Sub Section

Sub content.`;

      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(2);
      expect(sections[0]!.heading).toBe('Main Section');
      expect(sections[1]!.heading).toBe('Sub Section');
    });

    it('should skip empty intro sections', () => {
      const content = `## First Heading

Content here.`;

      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(1);
      expect(sections[0]!.heading).toBe('First Heading');
      expect(sections[0]!.sectionIndex).toBe(0);
    });

    it('should handle empty content', () => {
      const sections = chunkIntoSections('');
      expect(sections).toHaveLength(0);
    });

    it('should handle whitespace-only content', () => {
      const sections = chunkIntoSections('   \n\n  ');
      expect(sections).toHaveLength(0);
    });

    it('should trim section content', () => {
      const content = `## Heading

  Content with whitespace.

`;
      const sections = chunkIntoSections(content);

      expect(sections).toHaveLength(1);
      expect(sections[0]!.content).not.toMatch(/^\s/);
      expect(sections[0]!.content).not.toMatch(/\s$/);
    });
  });

  describe('computeContentHash', () => {
    it('should return a hex string', () => {
      const hash = computeContentHash('hello world');
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('should return the same hash for the same content', () => {
      const hash1 = computeContentHash('test content');
      const hash2 = computeContentHash('test content');
      expect(hash1).toBe(hash2);
    });

    it('should return different hashes for different content', () => {
      const hash1 = computeContentHash('content A');
      const hash2 = computeContentHash('content B');
      expect(hash1).not.toBe(hash2);
    });

    it('should be whitespace-sensitive', () => {
      const hash1 = computeContentHash('hello');
      const hash2 = computeContentHash('hello ');
      expect(hash1).not.toBe(hash2);
    });
  });
});
