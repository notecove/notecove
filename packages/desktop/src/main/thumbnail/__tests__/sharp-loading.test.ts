/**
 * Sharp module resolution test
 *
 * Verifies that `sharp` and all its required dependencies can be loaded in
 * the current Node.js/Jest environment. This acts as a regression guard for
 * the class of bug where sharp's transitive dependencies (detect-libc, semver,
 * @img/colour) are absent from the packaged Electron app because pnpm stores
 * them only in its virtual store rather than in packages/desktop/node_modules/.
 *
 * If sharp or any of its dependencies are not resolvable, this test fails —
 * which in turn means semantic search would be broken in the packaged app
 * (because @huggingface/transformers eagerly require("sharp") at load time).
 */

// Sharp is NOT mocked in jest.config.js — this exercises real module resolution.
import sharp from 'sharp';

describe('sharp module resolution', () => {
  it('loads sharp without throwing', () => {
    // sharp should be a constructor function
    expect(typeof sharp).toBe('function');
  });

  it('sharp has the expected API surface', () => {
    // Verify the module loaded fully (all lib/*.js files, including colour.js
    // which requires @img/colour, and libvips.js which requires detect-libc + semver)
    expect(typeof sharp.format).toBe('object');
    expect(typeof sharp.versions).toBe('object');
  });
});
