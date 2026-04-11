/**
 * Embedding Service
 *
 * Handles text chunking, content hashing, and model inference for semantic search.
 * Uses @xenova/transformers with the all-MiniLM-L6-v2 model (384-dimensional embeddings).
 */

import { createHash } from 'crypto';

// ============================================================================
// Types
// ============================================================================

export interface Section {
  /** Heading text, null for pre-first-heading intro */
  heading: string | null;
  /** Kebab-case heading ID for deep-link anchors */
  headingId: string | null;
  /** Index of this section within the document */
  sectionIndex: number;
  /** Section text content (including the heading line) */
  content: string;
}

// ============================================================================
// Section Chunking
// ============================================================================

/**
 * Split document content into sections on heading boundaries.
 * Headings at any level (#, ##, ###, etc.) are section boundaries.
 */
export function chunkIntoSections(content: string): Section[] {
  if (!content || !content.trim()) {
    return [];
  }

  const sections: Section[] = [];
  // Split on lines that start with one or more # followed by a space
  const parts = content.split(/\n(?=#{1,6} )/g);
  let sectionIndex = 0;

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    // Check if this part starts with a heading
    const headingMatch = trimmed.match(/^(#{1,6}) (.+)/);

    if (headingMatch) {
      const headingText = headingMatch[2]!.trim();
      sections.push({
        heading: headingText,
        headingId: headingText
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, '')
          .replace(/\s+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, ''),
        sectionIndex,
        content: trimmed,
      });
    } else {
      // Pre-heading intro content
      sections.push({
        heading: null,
        headingId: null,
        sectionIndex,
        content: trimmed,
      });
    }

    sectionIndex++;
  }

  return sections;
}

// ============================================================================
// Content Hashing
// ============================================================================

/**
 * Compute SHA-256 hash of content for change detection.
 * Used to skip re-embedding unchanged sections.
 */
export function computeContentHash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

// ============================================================================
// Model Loading & Inference
// ============================================================================

export const MODEL_NAME = 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMENSIONS = 384;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let extractorPipeline: any = null;

/**
 * Resolve the path to the bundled model directory.
 *
 * Production (packaged app): models live in app Resources/resources/models/
 * Development: models live in packages/desktop/resources/models/
 */
function resolveModelsPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('path') as typeof import('path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app } = require('electron') as typeof import('electron');

  if (app.isPackaged) {
    // process.resourcesPath = Contents/Resources in the packaged .app
    return path.join(process.resourcesPath, 'resources', 'models');
  }
  // In dev/electron-vite dev mode, __dirname is dist-electron/main/
  // resources/ lives at packages/desktop/resources/
  return path.join(__dirname, '..', '..', '..', 'resources', 'models');
}

/**
 * Lazily load the embedding model pipeline.
 * Configures @xenova/transformers to use the bundled local model so no
 * network request is made at runtime.
 */
async function getExtractor(): Promise<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (text: string, options: { pooling: string; normalize: boolean }) => Promise<any>
> {
  if (!extractorPipeline) {
    // Dynamic import to avoid loading the model at module load time.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const transformers = require('@xenova/transformers') as {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pipeline: (task: string, model: string, options?: Record<string, unknown>) => Promise<any>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      env: Record<string, any>;
    };

    // Point to bundled model files — avoids HuggingFace network requests at runtime.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    transformers.env['localModelPath'] = resolveModelsPath();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    transformers.env['allowRemoteModels'] = false;

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    extractorPipeline = await transformers.pipeline('feature-extraction', MODEL_NAME, {
      quantized: true,
    });
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return extractorPipeline;
}

/**
 * Embed a single text string into a Float32Array of EMBEDDING_DIMENSIONS.
 */
export async function embedText(text: string): Promise<Float32Array> {
  const model = await getExtractor();
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
  const output = await model(text, { pooling: 'mean', normalize: true });
  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
  const data: number[] = Array.from(output.data ?? output);
  return new Float32Array(data);
}

/**
 * Embed multiple texts in sequence.
 * Returns an array of Float32Arrays, one per input text.
 */
export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  const results: Float32Array[] = [];
  for (const text of texts) {
    results.push(await embedText(text));
  }
  return results;
}

/**
 * Reset the model pipeline (for testing or cleanup).
 */
export function resetModel(): void {
  extractorPipeline = null;
}
