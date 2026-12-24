/**
 * Builds the headless daemon as a single self-contained executable via Node's SEA
 * (Single Executable Application) mechanism — no Electron, no system Node.js required
 * on the target machine; the Node runtime itself is embedded in the binary.
 *
 * Replaces the earlier electron-builder.headless.json5 approach: the daemon has zero
 * live runtime Electron API dependency (verified by walking its real import graph —
 * see check-headless-electron-imports.ts), so Electron was only ever being used as a
 * portable embeddable Node runtime. SEA does that job directly and more simply.
 *
 * How it works, end to end:
 *   1. esbuild bundles a tiny wrapper (calls daemon-entry.ts's `main()` directly —
 *      there is no self-exec guard, bootstrap.ts normally calls it explicitly) into a
 *      single CJS file. Native addons are left as external `require()` calls since
 *      they're compiled .node files, not JS that can be bundled.
 *   2. Those external requires are rewritten (patchNativeRequires) to go through a
 *      real, disk-resolving `require` — SEA's embedded script resolves bare and
 *      relative requires alike through a builtins-only resolver that can't see them.
 *   3. `node --experimental-sea-config` turns that bundle into a blob, which `postject`
 *      injects into a copy of the `node` binary.
 *   4. The native addons' real (pnpm-symlink-dereferenced) package directories are
 *      copied next to the binary so the disk-resolving require can find them.
 *   5. A minimal `package.json` stub (name + real version) is dropped alongside the
 *      binary — daemon-entry.ts's `loadVersion()` walks up from its own directory
 *      looking for this, same as it would inside a normal install.
 *   6. The `notecove` CLI is built the same way (packages/cli/scripts/build-sea.ts)
 *      into the same output directory, so a machine running the daemon also has the
 *      CLI available out of the box (GH #33 scope decision).
 *
 * Usage: tsx scripts/build-headless-sea.ts [--out <dir>] [--target-arch <arm64|x64>]
 * Must run on the target platform (Linux has no single-host cross-arch path; see
 * scripts/headless-sea-linux-build.sh for its per-arch-container orchestration). On
 * macOS, --target-arch arm64 may differ from the host arch: Xcode's clang can
 * cross-compile native addons for Apple Silicon, and resolve-node-binary.ts downloads
 * a matching `node` binary to inject the SEA blob into. macOS x64 is rejected as a
 * target (cross-arch or native) by resolve-node-binary.ts — Node.js SEA binaries are
 * broken on macOS x86_64 by an upstream, deliberately-unfixed Node.js bug.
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
import { inject } from 'postject';
import { patchNativeRequires } from '../src/main/headless-sea/patch-native-requires';
import {
  assertCrossArchBuildSupported,
  resolveNodeBinaryForArch,
} from '../src/main/headless-sea/resolve-node-binary';

const DESKTOP_ROOT = join(__dirname, '..');
const CLI_ROOT = join(DESKTOP_ROOT, '..', 'cli');
const SCRATCH = join(DESKTOP_ROOT, '.headless-sea-build');
const PACKAGE_VERSION: string = JSON.parse(
  readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf-8')
).version;

// Native addons reachable from the daemon's import graph that esbuild must leave as
// external `require()` calls (compiled .node files, not bundleable JS) and that
// therefore need both the createRequire patch AND their real package directory copied
// into the output. Platform-specific sqlite-vec variants are added per-host below.
const NATIVE_PACKAGES = ['better-sqlite3', '@mongodb-js/zstd', 'sqlite-vec'];

const SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function sh(cmd: string, cwd = DESKTOP_ROOT, extraEnv: Record<string, string> = {}): void {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
}

function sqliteVecNativePackageName(platform: string, arch: string): string {
  if (platform === 'darwin' && arch === 'arm64') return 'sqlite-vec-darwin-arm64';
  if (platform === 'linux' && arch === 'x64') return 'sqlite-vec-linux-x64';
  if (platform === 'linux' && arch === 'arm64') return 'sqlite-vec-linux-arm64';
  throw new Error(`Unsupported platform/arch for headless SEA build: ${platform}/${arch}`);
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
    DESKTOP_ROOT,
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
  console.log(`[build-headless-sea] target ${process.platform}/${targetArch} -> ${outDir}`);

  console.log(
    '[build-headless-sea] verifying no eager top-level electron import is reachable from the daemon entry points'
  );
  sh('tsx scripts/check-headless-electron-imports.ts');

  console.log(
    '[build-headless-sea] rebuilding native modules against plain Node ABI (not Electron)'
  );
  const crossArchEnv =
    targetArch === hostArch
      ? {}
      : { npm_config_arch: targetArch, npm_config_target_arch: targetArch };
  sh('pnpm run rebuild:node', DESKTOP_ROOT, crossArchEnv);

  try {
    await buildInto(outDir, targetArch);
  } finally {
    // Cross-building leaves better-sqlite3's compiled addon targeting the OTHER arch
    // (it's the same physical pnpm-store file desktop/cli/tools all symlink to) — restore
    // it for this host's own arch so local dev/test isn't left broken, even on failure.
    if (targetArch !== hostArch) {
      console.log('[build-headless-sea] restoring native modules to the host arch for local use');
      sh('pnpm run rebuild:node');
    }
  }
}

async function buildInto(outDir: string, targetArch: string): Promise<void> {
  rmSync(SCRATCH, { recursive: true, force: true });
  mkdirSync(SCRATCH, { recursive: true });

  const entryFile = join(SCRATCH, 'sea-entry.ts');
  writeFileSync(
    entryFile,
    [
      `import { main } from ${JSON.stringify(join(DESKTOP_ROOT, 'src/main/daemon-entry'))};`,
      'main().catch((err: unknown) => {',
      "  console.error('[Headless] Fatal error during startup:', err);",
      '  process.exit(1);',
      '});',
      '',
    ].join('\n')
  );

  const sqliteVecNative = sqliteVecNativePackageName(process.platform, targetArch);
  const bundlePath = join(SCRATCH, 'daemon.cjs');
  console.log(
    '[build-headless-sea] bundling daemon-entry.ts into a single self-contained CJS file'
  );
  const esbuild = require.resolve('esbuild/bin/esbuild');
  execFileSync(
    esbuild,
    [
      entryFile,
      '--bundle',
      '--platform=node',
      '--format=cjs',
      '--target=node22',
      ...[...NATIVE_PACKAGES, sqliteVecNative, 'electron'].map((p) => `--external:${p}`),
      `--outfile=${bundlePath}`,
    ],
    { stdio: 'inherit' }
  );

  const bundled = require('fs').readFileSync(bundlePath, 'utf-8');
  const patched = patchNativeRequires(bundled, NATIVE_PACKAGES);
  writeFileSync(bundlePath, patched);

  console.log('[build-headless-sea] generating SEA blob');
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

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const binaryPath = join(outDir, 'notecove-headless');
  copyFileSync(resolveNodeBinaryForArch(targetArch), binaryPath);
  if (process.platform === 'darwin') {
    sh(`codesign --remove-signature ${JSON.stringify(binaryPath)}`);
  }

  console.log('[build-headless-sea] injecting blob into the binary');
  await inject(binaryPath, 'NODE_SEA_BLOB', require('fs').readFileSync(blobPath), {
    sentinelFuse: SENTINEL_FUSE,
    ...(process.platform === 'darwin' ? { machoSegmentName: 'NODE_SEA' } : {}),
  });
  chmodSync(binaryPath, 0o755);
  if (process.platform === 'darwin') {
    sh(`codesign --sign - ${JSON.stringify(binaryPath)}`);
  }

  console.log('[build-headless-sea] copying native addon packages (dereferencing pnpm symlinks)');
  const nodeModulesOut = join(outDir, 'node_modules');
  mkdirSync(nodeModulesOut, { recursive: true });
  for (const pkg of [...NATIVE_PACKAGES, sqliteVecNative]) {
    const src = join(DESKTOP_ROOT, 'node_modules', pkg);
    const dest = join(nodeModulesOut, pkg);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(realpathSync(src), dest, { recursive: true, dereference: true });
  }

  writeFileSync(
    join(outDir, 'package.json'),
    JSON.stringify({ name: '@notecove/desktop', version: PACKAGE_VERSION }, null, 2) + '\n'
  );

  console.log('[build-headless-sea] building the notecove CLI into the same output directory');
  sh(
    `pnpm run build:sea -- --out ${JSON.stringify(outDir)} --target-arch ${JSON.stringify(targetArch)}`,
    CLI_ROOT
  );

  console.log(`[build-headless-sea] done: ${outDir}`);
}

main().catch((err: unknown) => {
  console.error('[build-headless-sea] failed:', err);
  process.exit(1);
});
