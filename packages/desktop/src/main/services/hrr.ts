/**
 * Holographic Reduced Representations (HRR) — research spike implementation.
 *
 * Uses direct O(D²) DFT (no FFT library dependency) — correct for any dimension,
 * adequate throughput for PoC (D=384 ≈ 2ms/binding). Production use would need
 * a mixed-radix FFT or a power-of-2 dimension.
 *
 * Two variants:
 *   - Raw HRR: circular convolution of arbitrary vectors; unbinding is approximate.
 *   - FHRR: vectors projected to unit Fourier magnitude first; unbinding is exact.
 *
 * Key invariant: all vectors must have the same length D.
 */

// Cached trig tables for the last DIM seen — avoids recomputing cos/sin on every call.
let cachedDim = 0;
let cosTable: Float64Array | null = null;
let sinTable: Float64Array | null = null;

function buildTrigTables(dim: number): void {
  if (dim === cachedDim) return;
  cachedDim = dim;
  cosTable = new Float64Array(dim * dim);
  sinTable = new Float64Array(dim * dim);
  for (let k = 0; k < dim; k++) {
    for (let j = 0; j < dim; j++) {
      const angle = (2 * Math.PI * j * k) / dim;
      cosTable[k * dim + j] = Math.cos(angle);
      sinTable[k * dim + j] = Math.sin(angle);
    }
  }
}

/**
 * Circular convolution: c[j] = Σ(k) a[k] * b[(j-k+D) % D]
 *
 * Commutative, associative. Result is approximately orthogonal to both
 * inputs when vectors are i.i.d. N(0, 1/D). O(D²).
 */
export function circularConvolve(a: Float32Array, b: Float32Array): Float32Array {
  if (a.length !== b.length) {
    throw new Error(`circularConvolve: dimension mismatch (${a.length} vs ${b.length})`);
  }
  const D = a.length;
  const c = new Float32Array(D);
  for (let j = 0; j < D; j++) {
    let sum = 0;
    for (let k = 0; k < D; k++) {
      sum += a[k]! * b[(j - k + D) % D]!;
    }
    c[j] = sum;
  }
  return c;
}

/**
 * Approximate inverse: unbind(a⊛b, a) ≈ b.
 *
 * Implemented as circular convolution with the reversal of the key:
 *   reverse(a)[j] = a[(D - j) % D]
 *
 * For FHRR-projected vectors (unit Fourier magnitude), this is exact.
 * For raw Gaussian vectors, it is approximate (K=1 gives high cosine similarity).
 */
export function unbind(composite: Float32Array, key: Float32Array): Float32Array {
  if (composite.length !== key.length) {
    throw new Error(`unbind: dimension mismatch (${composite.length} vs ${key.length})`);
  }
  const D = key.length;
  const rev = new Float32Array(D);
  rev[0] = key[0]!;
  for (let j = 1; j < D; j++) {
    rev[j] = key[D - j]!;
  }
  return circularConvolve(composite, rev);
}

/**
 * FHRR projection: project vector to unit Fourier magnitude.
 *
 * Each DFT coefficient is normalized to unit magnitude (magnitude → 1, phase preserved).
 * After projection, the reversal is an exact convolution inverse (no approximation error).
 *
 * Projection is idempotent: fhrrProject(fhrrProject(x)) ≈ fhrrProject(x).
 * O(D²) via direct DFT.
 */
export function fhrrProject(x: Float32Array): Float32Array {
  const D = x.length;
  buildTrigTables(D);
  const ct = cosTable!;
  const st = sinTable!;

  // Forward DFT → complex coefficients (re, im)
  const re = new Float64Array(D);
  const im = new Float64Array(D);
  for (let k = 0; k < D; k++) {
    let reK = 0;
    let imK = 0;
    const base = k * D;
    for (let j = 0; j < D; j++) {
      const xj = x[j]!;
      reK += xj * ct[base + j]!;
      imK -= xj * st[base + j]!; // DFT convention: exp(-2πi jk/D)
    }
    re[k] = reK;
    im[k] = imK;
  }

  // Normalize each coefficient to unit magnitude (preserve phase)
  for (let k = 0; k < D; k++) {
    const mag = Math.sqrt(re[k]! * re[k]! + im[k]! * im[k]!);
    if (mag > 1e-10) {
      re[k] = re[k]! / mag;
      im[k] = im[k]! / mag;
    }
    // Zero magnitude → treat as 1+0i (arbitrary but avoids NaN)
    else {
      re[k] = 1;
      im[k] = 0;
    }
  }

  // Inverse DFT → real output (imaginary part should be negligible due to conjugate symmetry)
  const out = new Float32Array(D);
  for (let j = 0; j < D; j++) {
    let realJ = 0;
    for (let k = 0; k < D; k++) {
      const base = k * D;
      realJ += re[k]! * ct[base + j]! - im[k]! * st[base + j]!;
    }
    out[j] = realJ / D;
  }
  return out;
}

/**
 * L2 normalize a vector to unit length. Returns zero vector if input is zero.
 */
export function normalize(v: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i]! * v[i]!;
  norm = Math.sqrt(norm);
  if (norm < 1e-10) return new Float32Array(v.length);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i]! / norm;
  return out;
}

/**
 * Cosine similarity in [-1, 1]. Returns 0 if either vector is zero.
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  normA = Math.sqrt(normA);
  normB = Math.sqrt(normB);
  if (normA < 1e-10 || normB < 1e-10) return 0;
  return dot / (normA * normB);
}

/**
 * Mean-pool an array of vectors into a single vector (same dimension).
 * Throws for empty array or dimension mismatch.
 */
export function meanPool(vectors: Float32Array[]): Float32Array {
  if (vectors.length === 0) throw new Error('meanPool: empty array');
  const D = vectors[0]!.length;
  const out = new Float32Array(D);
  for (const v of vectors) {
    if (v.length !== D) throw new Error(`meanPool: dimension mismatch (${v.length} vs ${D})`);
    for (let i = 0; i < D; i++) out[i]! += v[i]!;
  }
  for (let i = 0; i < D; i++) out[i]! /= vectors.length;
  return out;
}
