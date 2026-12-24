/**
 * Builds the `notecove` CLI as a single self-contained executable via Node's SEA
 * (Single Executable Application) mechanism — no system Node.js required on the
 * target machine. Mirrors packages/desktop/scripts/build-headless-sea.ts, which does
 * the same for the headless daemon; this exists so a machine running the headless
 * daemon also has the CLI available out of the box (GH #33), without requiring a
 * separate Node.js install just to run `notecove`.
 *
 * How it works, end to end:
 *   1. esbuild bundles src/index.ts into a single CJS file. better-sqlite3 (the only
 *      native addon the CLI touches) is left as an external `require()` call since
 *      it's a compiled .node file, not JS that can be bundled.
 *   2. That external require is rewritten (patchNativeRequires) to go through a real,
 *      disk-resolving `require` — SEA's embedded script resolves bare and relative
 *      requires alike through a builtins-only resolver that can't see it.
 *   3. `node --experimental-sea-config` turns that bundle into a blob, which `postject`
 *      injects into a copy of the `node` binary.
 *   4. better-sqlite3's real (pnpm-symlink-dereferenced) package directory is copied
 *      next to the binary so the disk-resolving require can find it.
 *
 * Usage: tsx scripts/build-sea.ts [--out <dir>] [--target-arch <arm64|x64>]
 * Must run on the target platform. On macOS, --target-arch arm64 may differ from the
 * host arch — see resolve-node-binary.ts for how cross-arch builds work, and why
 * macOS x64 is rejected as a target entirely (upstream Node.js SEA bug).
 */
import { execFileSync, execSync } from 'child_process';
import {
  mkdirSync,
  rmSync,
  cpSync,
  copyFileSync,
  writeFileSync,
  chmodSync,
  realpathSync,
  readFileSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { inject } from 'postject';
import { patchNativeRequires } from '../src/headless-sea/patch-native-requires';
import {
  assertCrossArchBuildSupported,
  resolveNodeBinaryForArch,
} from '../src/headless-sea/resolve-node-binary';

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_ROOT = join(__dirname, '..');
const SCRATCH = join(CLI_ROOT, '.cli-sea-build');
const PACKAGE_VERSION: string = JSON.parse(
  readFileSync(join(CLI_ROOT, 'package.json'), 'utf-8')
).version;

const NATIVE_PACKAGES = ['better-sqlite3'];

// esbuild's node-builtin detection (as of 0.28.x) doesn't recognize every builtin
// subpath export, e.g. `readline/promises` — externalize Node builtins explicitly,
// matching scripts/bundle.mjs's list for the non-SEA bundle target.
const NODE_BUILTINS = [
  'fs',
  'fs/promises',
  'path',
  'os',
  'http',
  'https',
  'url',
  'util',
  'crypto',
  'stream',
  'events',
  'buffer',
  'readline',
  'readline/promises',
  'child_process',
  'net',
  'tty',
  'process',
];

const SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function sh(cmd: string, cwd = CLI_ROOT, extraEnv: Record<string, string> = {}): void {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
}

function parseTargetArch(): string {
  const idx = process.argv.indexOf('--target-arch');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1]!;
  return process.arch;
}

function parseOutDir(targetArch: string): string {
  const idx = process.argv.indexOf('--out');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1]!;
  return join(
    CLI_ROOT,
    '..',
    '..',
    'headless-release',
    PACKAGE_VERSION,
    `${process.platform}-${targetArch}`
  );
}

async function main(): Promise<void> {
  const hostArch = process.arch;
  const targetArch = parseTargetArch();
  assertCrossArchBuildSupported(process.platform, hostArch, targetArch);
  const outDir = parseOutDir(targetArch);
  console.log(`[build-cli-sea] target ${process.platform}/${targetArch} -> ${outDir}`);

  console.log('[build-cli-sea] rebuilding native modules against plain Node ABI');
  const crossArchEnv =
    targetArch === hostArch
      ? {}
      : { npm_config_arch: targetArch, npm_config_target_arch: targetArch };
  sh('pnpm run rebuild:node', CLI_ROOT, crossArchEnv);

  try {
    await buildInto(outDir, targetArch);
  } finally {
    // Same physical pnpm-store better-sqlite3 binary as desktop/tools — restore it for
    // this host's own arch so local dev/test isn't left broken, even on failure.
    if (targetArch !== hostArch) {
      console.log('[build-cli-sea] restoring native modules to the host arch for local use');
      sh('pnpm run rebuild:node');
    }
  }
}

async function buildInto(outDir: string, targetArch: string): Promise<void> {
  rmSync(SCRATCH, { recursive: true, force: true });
  mkdirSync(SCRATCH, { recursive: true });

  const bundlePath = join(SCRATCH, 'cli.cjs');
  console.log('[build-cli-sea] bundling src/index.ts into a single self-contained CJS file');
  const esbuild = require.resolve('esbuild/bin/esbuild');
  execFileSync(
    esbuild,
    [
      join(CLI_ROOT, 'src/index.ts'),
      '--bundle',
      '--platform=node',
      '--format=cjs',
      '--target=node22',
      ...[...NATIVE_PACKAGES, ...NODE_BUILTINS].map((p) => `--external:${p}`),
      `--outfile=${bundlePath}`,
    ],
    { stdio: 'inherit' }
  );

  // esbuild preserves src/index.ts's `#!/usr/bin/env node` shebang in the bundle output.
  // That's correct for the bundle.mjs CJS-runner distribution target, but SEA's embedded
  // main script is parsed as plain JS (no OS shebang-stripping step), so it must go.
  const bundled = readFileSync(bundlePath, 'utf-8').replace(/^#!.*\n/, '');
  const patched = patchNativeRequires(bundled, NATIVE_PACKAGES);
  writeFileSync(bundlePath, patched);

  console.log('[build-cli-sea] generating SEA blob');
  const seaConfigPath = join(SCRATCH, 'sea-config.json');
  const blobPath = join(SCRATCH, 'sea-prep.blob');
  writeFileSync(
    seaConfigPath,
    JSON.stringify(
      { main: bundlePath, output: blobPath, disableExperimentalSEAWarning: true },
      null,
      2
    )
  );
  sh(`node --experimental-sea-config ${JSON.stringify(seaConfigPath)}`);

  mkdirSync(outDir, { recursive: true });
  const binaryPath = join(outDir, 'notecove');
  copyFileSync(resolveNodeBinaryForArch(targetArch), binaryPath);
  if (process.platform === 'darwin') {
    sh(`codesign --remove-signature ${JSON.stringify(binaryPath)}`);
  }

  console.log('[build-cli-sea] injecting blob into the binary');
  await inject(binaryPath, 'NODE_SEA_BLOB', readFileSync(blobPath), {
    sentinelFuse: SENTINEL_FUSE,
    ...(process.platform === 'darwin' ? { machoSegmentName: 'NODE_SEA' } : {}),
  });
  chmodSync(binaryPath, 0o755);
  if (process.platform === 'darwin') {
    sh(`codesign --sign - ${JSON.stringify(binaryPath)}`);
  }

  console.log('[build-cli-sea] copying native addon packages (dereferencing pnpm symlinks)');
  const nodeModulesOut = join(outDir, 'node_modules');
  mkdirSync(nodeModulesOut, { recursive: true });
  for (const pkg of NATIVE_PACKAGES) {
    const src = join(CLI_ROOT, 'node_modules', pkg);
    const dest = join(nodeModulesOut, pkg);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(realpathSync(src), dest, { recursive: true, dereference: true });
  }

  console.log(`[build-cli-sea] done: ${outDir}`);
}

main().catch((err: unknown) => {
  console.error('[build-cli-sea] failed:', err);
  process.exit(1);
});
