import {
  circularConvolve,
  fhrrProject,
  unbind,
  normalize,
  cosineSimilarity,
  meanPool,
} from '../hrr';

const DIM = 384;

function randomGaussian(dim: number, seed = 42): Float32Array {
  // Deterministic PRNG (mulberry32) for reproducible tests
  let state = seed;
  const rand = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Box-Muller for Gaussian N(0, 1/dim)
  const v = new Float32Array(dim);
  for (let i = 0; i < dim; i += 2) {
    const u1 = rand();
    const u2 = rand();
    const mag = Math.sqrt((-2 * Math.log(u1 + 1e-10)) / dim);
    v[i] = mag * Math.cos(2 * Math.PI * u2);
    if (i + 1 < dim) v[i + 1] = mag * Math.sin(2 * Math.PI * u2);
  }
  return v;
}

describe('HRR math primitives', () => {
  describe('circularConvolve', () => {
    it('preserves vector length', () => {
      const a = randomGaussian(DIM, 1);
      const b = randomGaussian(DIM, 2);
      const c = circularConvolve(a, b);
      expect(c.length).toBe(DIM);
    });

    it('is commutative', () => {
      const a = randomGaussian(DIM, 1);
      const b = randomGaussian(DIM, 2);
      const ab = circularConvolve(a, b);
      const ba = circularConvolve(b, a);
      for (let i = 0; i < DIM; i++) {
        expect(Math.abs(ab[i]! - ba[i]!)).toBeLessThan(1e-4);
      }
    });

    it('result is approximately orthogonal to both inputs', () => {
      // For Gaussian vectors, a⊛b should have near-zero dot product with a and b
      const a = randomGaussian(DIM, 1);
      const b = randomGaussian(DIM, 2);
      const c = circularConvolve(a, b);
      const cosAC = cosineSimilarity(a, c);
      const cosBC = cosineSimilarity(b, c);
      expect(Math.abs(cosAC)).toBeLessThan(0.15);
      expect(Math.abs(cosBC)).toBeLessThan(0.15);
    });

    it('throws for mismatched dimensions', () => {
      const a = new Float32Array(DIM);
      const b = new Float32Array(DIM + 1);
      expect(() => circularConvolve(a, b)).toThrow();
    });
  });

  describe('fhrrProject', () => {
    it('preserves vector length', () => {
      const a = randomGaussian(DIM, 3);
      const projected = fhrrProject(a);
      expect(projected.length).toBe(DIM);
    });

    it('is idempotent: projecting twice gives same result as projecting once', () => {
      const a = randomGaussian(DIM, 4);
      const once = fhrrProject(a);
      const twice = fhrrProject(once);
      for (let i = 0; i < DIM; i++) {
        expect(Math.abs(once[i]! - twice[i]!)).toBeLessThan(1e-4);
      }
    });

    it('each DFT coefficient has unit magnitude after projection', () => {
      // This is the defining property of FHRR:
      // for each frequency k, |F(projected)[k]| ≈ 1 (scaled by sqrt(DIM) convention)
      // We verify by checking that circular convolution with its own inverse gives identity
      const a = randomGaussian(DIM, 5);
      const pa = fhrrProject(a);
      // pa ⊛ inverse(pa) should equal the identity (delta function at 0)
      // i.e., cosine similarity to the original should be very high after unbinding
      const bound = circularConvolve(pa, pa);
      // unbind by convolving with pa* (approximate inverse = same as pa for FHRR)
      const unbound = unbind(bound, pa);
      // result should be approximately pa
      expect(cosineSimilarity(unbound, pa)).toBeGreaterThan(0.99);
    });
  });

  describe('unbind', () => {
    it('recovers the filler exactly for FHRR vectors (K=1)', () => {
      const a = fhrrProject(randomGaussian(DIM, 10));
      const b = fhrrProject(randomGaussian(DIM, 11));
      const bound = circularConvolve(a, b);
      const recovered = unbind(bound, a);
      expect(cosineSimilarity(recovered, b)).toBeGreaterThan(0.99);
    });

    it('recovery is much better than random for K=1 with Gaussian vectors', () => {
      const a = randomGaussian(DIM, 12);
      const b = randomGaussian(DIM, 13);
      const random = randomGaussian(DIM, 99);
      const bound = circularConvolve(a, b);
      const recovered = unbind(bound, a);
      const cosToTarget = cosineSimilarity(recovered, b);
      const cosToRandom = Math.abs(cosineSimilarity(recovered, random));
      expect(cosToTarget).toBeGreaterThan(cosToRandom + 0.5);
    });

    it('superposition K=5: clean-up identifies correct filler (cosine to target beats all non-targets)', () => {
      // For unit-norm FHRR vectors: E[cos(recovered, target)] ≈ 1/sqrt(K) = 1/sqrt(5) ≈ 0.447.
      // D-scaling helps the dot-product SNR for clean-up, not the raw cosine.
      // The meaningful invariant: target cosine > every non-target cosine (clean-up succeeds).
      const roles = Array.from({ length: 5 }, (_, i) => fhrrProject(randomGaussian(DIM, 20 + i)));
      const fillers = Array.from({ length: 5 }, (_, i) => fhrrProject(randomGaussian(DIM, 30 + i)));
      // T = Σ(rᵢ ⊛ fᵢ)
      const trace = new Float32Array(DIM);
      for (let i = 0; i < 5; i++) {
        const bound = circularConvolve(roles[i]!, fillers[i]!);
        for (let j = 0; j < DIM; j++) trace[j]! += bound[j]!;
      }
      // Unbind role 0 from trace; expect cosine ≈ 1/sqrt(5) ≈ 0.447
      const recovered = unbind(trace, roles[0]!);
      const cosToTarget = cosineSimilarity(recovered, fillers[0]!);
      expect(cosToTarget).toBeGreaterThan(0.35); // well below 1/sqrt(5) still achievable
      // Clean-up: target should rank first among all known fillers
      for (let i = 1; i < 5; i++) {
        expect(cosToTarget).toBeGreaterThan(cosineSimilarity(recovered, fillers[i]!));
      }
    });

    it('wrong key gives near-zero cosine to target', () => {
      const a = fhrrProject(randomGaussian(DIM, 40));
      const b = fhrrProject(randomGaussian(DIM, 41));
      const wrongKey = fhrrProject(randomGaussian(DIM, 42));
      const bound = circularConvolve(a, b);
      const recovered = unbind(bound, wrongKey);
      expect(Math.abs(cosineSimilarity(recovered, b))).toBeLessThan(0.2);
    });
  });

  describe('normalize', () => {
    it('produces unit-norm vector', () => {
      const v = randomGaussian(DIM, 50);
      const n = normalize(v);
      let norm = 0;
      for (let i = 0; i < DIM; i++) norm += n[i]! * n[i]!;
      expect(Math.sqrt(norm)).toBeCloseTo(1.0, 4);
    });

    it('preserves direction', () => {
      const v = randomGaussian(DIM, 51);
      const n = normalize(v);
      expect(cosineSimilarity(v, n)).toBeCloseTo(1.0, 4);
    });

    it('handles zero vector without throwing', () => {
      const v = new Float32Array(DIM);
      expect(() => normalize(v)).not.toThrow();
    });
  });

  describe('cosineSimilarity', () => {
    it('returns 1 for identical vectors', () => {
      const v = randomGaussian(DIM, 60);
      expect(cosineSimilarity(v, v)).toBeCloseTo(1.0, 4);
    });

    it('returns -1 for opposite vectors', () => {
      const v = randomGaussian(DIM, 61);
      const neg = new Float32Array(v.map((x) => -x));
      expect(cosineSimilarity(v, neg)).toBeCloseTo(-1.0, 4);
    });

    it('returns near 0 for orthogonal random vectors', () => {
      // Two independent random 384-dim vectors have expected cosine ≈ 0
      // with std ≈ 1/sqrt(384) ≈ 0.051
      const a = randomGaussian(DIM, 62);
      const b = randomGaussian(DIM, 63);
      expect(Math.abs(cosineSimilarity(a, b))).toBeLessThan(0.2);
    });
  });

  describe('meanPool', () => {
    it('returns vector of correct length', () => {
      const vecs = Array.from({ length: 3 }, (_, i) => randomGaussian(DIM, 70 + i));
      expect(meanPool(vecs).length).toBe(DIM);
    });

    it('mean of identical vectors equals that vector (normalized)', () => {
      const v = randomGaussian(DIM, 80);
      const pooled = meanPool([v, v, v]);
      expect(cosineSimilarity(pooled, v)).toBeCloseTo(1.0, 4);
    });

    it('throws for empty array', () => {
      expect(() => meanPool([])).toThrow();
    });
  });
});
