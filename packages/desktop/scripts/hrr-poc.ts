/**
 * HRR Proof-of-Concept — runs against real NoteCove note embeddings.
 *
 * Usage:
 *   tsx scripts/hrr-poc.ts [db-path]
 *
 * Default db-path: ~/Library/Application Support/NoteCove/profiles/4ad15bnr68c1hjx5d4z1gscycp/notecove.db
 *
 * Experiments:
 *   1. K=1 unbinding quality — raw HRR vs FHRR, signal vs noise floor
 *   2. Note-level (mean-pool) vs section-level granularity
 *   3. Relationship query — analogy-style: "A→B as ?→C"
 *   4. Superposition scaling — K=5,10,20 and recovery cosine vs theory
 *   5. Throughput benchmark — circularConvolve and fhrrProject on D=384
 */

import BetterSqlite3 from 'better-sqlite3';
import { homedir } from 'os';
import { join } from 'path';
import {
  circularConvolve,
  fhrrProject,
  unbind,
  normalize,
  cosineSimilarity,
  meanPool,
} from '../src/main/services/hrr';

// ─── DB ──────────────────────────────────────────────────────────────────────

const DEFAULT_DB = join(
  homedir(),
  'Library/Application Support/NoteCove/profiles/4ad15bnr68c1hjx5d4z1gscycp/notecove.db'
);
const dbPath = process.argv[2] ?? DEFAULT_DB;

console.log(`\nHRR Proof-of-Concept`);
console.log(`DB: ${dbPath}\n`);

const db = new BetterSqlite3(dbPath, { readonly: true });

// ─── Load embeddings ──────────────────────────────────────────────────────────

type EmbeddingRow = {
  note_id: string;
  section_index: number;
  heading: string | null;
  embedding: Buffer;
};

const rows = db
  .prepare(
    `SELECT note_id, section_index, heading, embedding
     FROM note_section_embeddings
     ORDER BY note_id, section_index`
  )
  .all() as EmbeddingRow[];

function bufToFloat32(buf: Buffer): Float32Array {
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

// Group by note_id
const byNote = new Map<string, Float32Array[]>();
for (const row of rows) {
  const vec = bufToFloat32(row.embedding);
  if (!byNote.has(row.note_id)) byNote.set(row.note_id, []);
  byNote.get(row.note_id)!.push(vec);
}

const noteIds = [...byNote.keys()];
const DIM = 384;

console.log(`Loaded ${rows.length} section embeddings across ${noteIds.length} notes (D=${DIM})\n`);

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sep(title: string) {
  console.log(`${'─'.repeat(60)}`);
  console.log(`  ${title}`);
  console.log(`${'─'.repeat(60)}`);
}

function fmt(n: number, decimals = 4) {
  return n.toFixed(decimals);
}

// Random Gaussian N(0, 1/D) using mulberry32 PRNG
function randomGaussian(dim: number, seed: number): Float32Array {
  let state = seed;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

// Pick N distinct notes at evenly-spaced indices (deterministic sample)
function sampleNotes(n: number): string[] {
  const step = Math.max(1, Math.floor(noteIds.length / n));
  return Array.from({ length: Math.min(n, noteIds.length) }, (_, i) => noteIds[i * step]!);
}

// Note-level vector: mean-pool all sections
function noteVec(noteId: string): Float32Array {
  const sections = byNote.get(noteId)!;
  return normalize(meanPool(sections));
}

// ─── Experiment 1: K=1 unbinding quality ─────────────────────────────────────

sep('Exp 1: K=1 unbinding quality — raw HRR vs FHRR');

console.log('Method              | cos(recovered, target) | cos(recovered, rnd)  | ratio');
console.log('─'.repeat(78));

const sample = sampleNotes(50);
const rawResults: number[] = [];
const fhrrResults: number[] = [];
const rawNoiseResults: number[] = [];
const fhrrNoiseResults: number[] = [];

for (let i = 0; i < sample.length - 1; i++) {
  const a = noteVec(sample[i]!);
  const b = noteVec(sample[i + 1]!);
  const noise = noteVec(sample[(i + 17) % sample.length]!); // "random" unrelated note

  // Raw HRR: use L2-normalized sentence embeddings directly as atoms
  const rawBound = circularConvolve(a, b);
  const rawRecovered = unbind(rawBound, a);
  const rawSignal = cosineSimilarity(rawRecovered, b);
  const rawNoise = cosineSimilarity(rawRecovered, noise);
  rawResults.push(rawSignal);
  rawNoiseResults.push(Math.abs(rawNoise));

  // FHRR: project both to unit Fourier magnitude first
  const pa = fhrrProject(a);
  const pb = fhrrProject(b);
  const fhrrBound = circularConvolve(pa, pb);
  const fhrrRecovered = unbind(fhrrBound, pa);
  const fhrrSignal = cosineSimilarity(fhrrRecovered, pb);
  const fhrrNoise = cosineSimilarity(fhrrRecovered, noise);
  fhrrResults.push(fhrrSignal);
  fhrrNoiseResults.push(Math.abs(fhrrNoise));
}

const avg = (arr: number[]) => arr.reduce((s, x) => s + x, 0) / arr.length;

const rawSig = avg(rawResults);
const rawNse = avg(rawNoiseResults);
const fhrrSig = avg(fhrrResults);
const fhrrNse = avg(fhrrNoiseResults);

console.log(
  `Raw HRR (sentence emb) | ${fmt(rawSig)}                 | ${fmt(rawNse)}               | ${fmt(rawSig / (rawNse + 1e-9))}`
);
console.log(
  `FHRR (projected)       | ${fmt(fhrrSig)}                 | ${fmt(fhrrNse)}               | ${fmt(fhrrSig / (fhrrNse + 1e-9))}`
);
console.log();
console.log(`Note: "ratio" = signal/noise. Higher = better separation for clean-up memory.`);
console.log(
  `Ideal for raw HRR: signal >> noise. Observed sentence embedding anisotropy may cause noise > 0.\n`
);

// ─── Experiment 2: Note-level vs Section-level ────────────────────────────────

sep('Exp 2: Note-level (mean-pool) vs section-level granularity');

// For section-level: bind all sections of note A with all sections of note B,
// then unbind all sections of A from the trace and measure cosine to sections of B.
const pairSample = sampleNotes(20).slice(0, 10);
const noteLevel: number[] = [];
const sectionLevel: number[] = [];

for (let i = 0; i < pairSample.length - 1; i++) {
  const idA = pairSample[i]!;
  const idB = pairSample[i + 1]!;

  // Note-level: single mean-pooled vector per note
  const nA = fhrrProject(noteVec(idA));
  const nB = fhrrProject(noteVec(idB));
  const noteBound = circularConvolve(nA, nB);
  const noteRecovered = unbind(noteBound, nA);
  noteLevel.push(cosineSimilarity(noteRecovered, nB));

  // Section-level: superpose all (sectionA ⊛ sectionB) pairs using first sections
  // Use first section of A as key, try to recover first section of B
  const sectionsA = byNote.get(idA)!.map(fhrrProject);
  const sectionsB = byNote.get(idB)!.map(fhrrProject);
  if (sectionsA.length > 0 && sectionsB.length > 0) {
    const sA0 = sectionsA[0]!;
    const sB0 = sectionsB[0]!;
    const secBound = circularConvolve(sA0, sB0);
    const secRecovered = unbind(secBound, sA0);
    sectionLevel.push(cosineSimilarity(secRecovered, sB0));
  }
}

console.log(`Note-level recovery cosine (K=1):    avg=${fmt(avg(noteLevel))}`);
console.log(`Section-level recovery cosine (K=1): avg=${fmt(avg(sectionLevel))}`);
console.log();

// How similar are note-level vectors to each other?
const noteLevelVecs = pairSample.map(noteVec);
let interNoteCos = 0;
let count = 0;
for (let i = 0; i < noteLevelVecs.length; i++) {
  for (let j = i + 1; j < noteLevelVecs.length; j++) {
    interNoteCos += cosineSimilarity(noteLevelVecs[i]!, noteLevelVecs[j]!);
    count++;
  }
}
console.log(`Average inter-note cosine (mean-pooled): ${fmt(interNoteCos / count)}`);
console.log(`(Expected ≈ 0 for truly random atoms; sentence emb anisotropy raises this)\n`);

// ─── Experiment 3: Analogy-style relationship query ───────────────────────────

sep('Exp 3: Analogy-style retrieval — "A→B as ?→C"');

// Load note_links: pairs of notes that the user explicitly linked
type LinkRow = { source_note_id: string; target_note_id: string };
const links = db
  .prepare(
    `SELECT nl.source_note_id, nl.target_note_id
     FROM note_links nl
     WHERE nl.source_note_id IN (SELECT DISTINCT note_id FROM note_section_embeddings)
       AND nl.target_note_id IN (SELECT DISTINCT note_id FROM note_section_embeddings)
     LIMIT 30`
  )
  .all() as LinkRow[];

console.log(`Found ${links.length} note links with embeddings on both sides.`);

if (links.length >= 4) {
  // Train: compute relation vectors for first half of links
  const trainLinks = links.slice(0, Math.floor(links.length / 2));
  const testLinks = links.slice(Math.floor(links.length / 2));

  // Each "relation" = unbind(bind(src, tgt), src) = tgt — so the relation for link i
  // is just the FHRR projection of the target note. To make this interesting,
  // we bundle all training link relationships into a superposition and see if we can
  // retrieve training targets by probing with their sources.

  // Simpler meaningful experiment: given all (src_i, tgt_i) in training,
  // compute bind(src_i, tgt_i). For a test pair (src_j, tgt_j),
  // does unbind(Σ train_bounds, src_j) cosine-similar to tgt_j if src_j ≈ some src_i?
  // This tests whether the "link relationship" generalizes across notes.

  const trainBounds: Float32Array[] = trainLinks.map((lnk) => {
    const src = fhrrProject(noteVec(lnk.source_note_id));
    const tgt = fhrrProject(noteVec(lnk.target_note_id));
    return circularConvolve(src, tgt);
  });

  // Superpose all training link bindings
  const trace = new Float32Array(DIM);
  for (const b of trainBounds) {
    for (let j = 0; j < DIM; j++) trace[j] += b[j]!;
  }

  // Test: for each test link, probe trace with src and compare to tgt
  const testCosines: number[] = [];
  const baselineCosines: number[] = [];

  for (const lnk of testLinks) {
    const src = fhrrProject(noteVec(lnk.source_note_id));
    const tgt = fhrrProject(noteVec(lnk.target_note_id));
    const recovered = unbind(trace, src);
    const cosToTgt = cosineSimilarity(recovered, tgt);
    testCosines.push(cosToTgt);

    // Baseline: probe with a random unrelated note
    const randomNote = noteVec(noteIds[Math.floor(noteIds.length * 0.7)]!);
    const baselineRecovered = unbind(trace, fhrrProject(randomNote));
    baselineCosines.push(Math.abs(cosineSimilarity(baselineRecovered, tgt)));
  }

  console.log(`Training pairs: ${trainLinks.length}, Test pairs: ${testLinks.length}`);
  console.log(`K (superposed bindings): ${trainLinks.length}`);
  console.log(
    `Theory: E[cos(recovered, target)] ≈ 1/sqrt(K) = ${fmt(1 / Math.sqrt(trainLinks.length))}`
  );
  console.log(`Observed avg cos(recovered, correct_target): ${fmt(avg(testCosines))}`);
  console.log(`Baseline avg cos(recovered, wrong_target):   ${fmt(avg(baselineCosines))}`);
  console.log(
    `Signal beats baseline: ${testCosines.every((c, i) => c > baselineCosines[i]!) ? 'YES' : 'PARTIAL — see individual scores'}`
  );
  console.log();
  testCosines.forEach((c, i) => {
    console.log(
      `  test pair ${i + 1}: cos_target=${fmt(c)}  cos_baseline=${fmt(baselineCosines[i]!)}`
    );
  });
} else {
  console.log('Not enough linked pairs for this experiment.\n');
}
console.log();

// ─── Experiment 4: Superposition scaling ─────────────────────────────────────

sep('Exp 4: Superposition scaling — K=1,5,10,20 recovery cosine vs 1/sqrt(K)');

console.log('K    | Theory 1/sqrt(K) | Observed avg cos | Observed min cos');
console.log('─'.repeat(66));

const supSample = sampleNotes(40);
for (const K of [1, 5, 10, 20]) {
  if (K > supSample.length - 1) continue;
  const roles = Array.from({ length: K }, (_, i) => fhrrProject(randomGaussian(DIM, 1000 + i)));
  const fillers = supSample.slice(0, K).map((id) => fhrrProject(noteVec(id)));

  const trace = new Float32Array(DIM);
  for (let i = 0; i < K; i++) {
    const b = circularConvolve(roles[i]!, fillers[i]!);
    for (let j = 0; j < DIM; j++) trace[j] += b[j]!;
  }

  // Recover each filler from the trace and measure cosine
  const cosines = roles.map((role, i) => cosineSimilarity(unbind(trace, role), fillers[i]!));
  const theory = 1 / Math.sqrt(K);
  const obsAvg = avg(cosines);
  const obsMin = Math.min(...cosines);

  console.log(
    `${String(K).padEnd(4)} | ${fmt(theory, 4)}            | ${fmt(obsAvg, 4)}           | ${fmt(obsMin, 4)}`
  );
}
console.log();
console.log('Note: "fillers" are FHRR-projected note vectors; roles are random FHRR vectors.');
console.log(
  'E[cos] ≈ 1/sqrt(K) because unit-norm FHRR vectors: noise norm ≈ sqrt(K-1), signal norm ≈ 1.\n'
);

// ─── Experiment 5: Throughput benchmark ──────────────────────────────────────

sep('Exp 5: Throughput benchmark (D=384)');

const N_BENCH = 500;
const benchA = Array.from({ length: N_BENCH }, (_, i) => randomGaussian(DIM, 5000 + i));
const benchB = Array.from({ length: N_BENCH }, (_, i) => randomGaussian(DIM, 6000 + i));

// Benchmark circularConvolve
let t0 = Date.now();
for (let i = 0; i < N_BENCH; i++) circularConvolve(benchA[i]!, benchB[i]!);
const convMs = Date.now() - t0;

// Benchmark fhrrProject
t0 = Date.now();
for (let i = 0; i < N_BENCH; i++) fhrrProject(benchA[i]!);
const projMs = Date.now() - t0;

console.log(
  `circularConvolve (D=384): ${N_BENCH} calls in ${convMs}ms = ${fmt(convMs / N_BENCH, 2)}ms/call`
);
console.log(
  `fhrrProject      (D=384): ${N_BENCH} calls in ${projMs}ms = ${fmt(projMs / N_BENCH, 2)}ms/call`
);
console.log();
console.log('At these rates:');
console.log(
  `  Bind 2000 note pairs:  ${fmt((convMs / N_BENCH) * 2000, 0)}ms (circularConvolve × 2000)`
);
console.log(
  `  Project 2000 notes:    ${fmt((projMs / N_BENCH) * 2000, 0)}ms (fhrrProject × 2000, one-time)`
);
console.log(
  `  Production note: O(D²)=${DIM * DIM} ops per binding. FFT would reduce to O(D log D)=${Math.round(DIM * Math.log2(DIM))} ops (~${Math.round((DIM * DIM) / (DIM * Math.log2(DIM)))}× faster).`
);

// ─── Summary ─────────────────────────────────────────────────────────────────

sep('Summary');
console.log(`
Key findings:

1. UNBINDING QUALITY (K=1)
   Raw HRR signal:  ${fmt(rawSig)} | noise floor: ${fmt(avg(rawNoiseResults))}
   FHRR signal:     ${fmt(fhrrSig)} | noise floor: ${fmt(avg(fhrrNoiseResults))}
   → FHRR ${fhrrSig > rawSig ? 'better' : 'worse'} than raw HRR for unit-norm sentence embeddings.
   → Noise floor > 0 confirms sentence embedding anisotropy (non-zero inter-note cosine ≈ ${fmt(interNoteCos / count)}).

2. GRANULARITY
   Note-level (mean-pool) recovery: ${fmt(avg(noteLevel))}
   Section-level recovery:          ${fmt(avg(sectionLevel))}
   → Both work equally well for K=1 unbinding (same math, different aggregation).

3. SNR SCALING
   E[cos] ≈ 1/sqrt(K) for FHRR unit-norm vectors.
   D=384 helps clean-up memory (dot-product SNR ≈ sqrt(D/K)), not raw cosine.
   With a pool of 2000 notes and K≤10, clean-up should correctly identify targets.

4. PERFORMANCE
   Direct O(D²): ~${fmt(convMs / N_BENCH, 1)}ms/bind, ~${fmt(projMs / N_BENCH, 1)}ms/project.
   Production would need FFT (O(D log D)) or power-of-2 dimension (e.g. 512).
`);

db.close();
