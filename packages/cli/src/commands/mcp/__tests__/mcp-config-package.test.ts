import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildPrintConfig } from '../print-config.js';
import { buildMcpbPackage } from '../package-builder.js';

describe('--print-config', () => {
  it('stdio mode: outputs valid JSON with command + args shape', () => {
    const output = buildPrintConfig({ binaryPath: '/usr/local/bin/notecove' });
    const parsed = JSON.parse(output) as unknown;
    expect(parsed).toMatchObject({
      mcpServers: {
        notecove: {
          command: '/usr/local/bin/notecove',
          args: ['mcp'],
        },
      },
    });
  });

  it('port mode: outputs valid JSON with url + Authorization header', () => {
    const output = buildPrintConfig({
      binaryPath: '/usr/local/bin/notecove',
      port: 3456,
      host: '127.0.0.1',
      secret: 'my-secret',
    });
    const parsed = JSON.parse(output) as unknown;
    expect(parsed).toMatchObject({
      mcpServers: {
        notecove: {
          url: 'http://127.0.0.1:3456/mcp',
          headers: {
            Authorization: 'Bearer my-secret',
          },
        },
      },
    });
  });
});

describe('--package', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-pkg-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('emits a .mcpb zip containing manifest.json', async () => {
    // Create a fake cli bundle to package
    const fakeBundlePath = path.join(tmpDir, 'cli.cjs');
    fs.writeFileSync(fakeBundlePath, '// fake bundle');

    const outPath = path.join(tmpDir, 'notecove-mcp.mcpb');
    await buildMcpbPackage({ bundlePath: fakeBundlePath, outputPath: outPath });

    expect(fs.existsSync(outPath)).toBe(true);

    // Verify it's a ZIP by checking magic bytes (PK header)
    const buf = fs.readFileSync(outPath);
    expect(buf[0]).toBe(0x50); // 'P'
    expect(buf[1]).toBe(0x4b); // 'K'

    // Verify it contains manifest.json by inspecting with unzip -l
    const listing = execFileSync('unzip', ['-l', outPath], { encoding: 'utf-8' });
    expect(listing).toContain('manifest.json');
  });

  it('manifest.json contains required fields', async () => {
    const fakeBundlePath = path.join(tmpDir, 'cli.cjs');
    fs.writeFileSync(fakeBundlePath, '// fake bundle');

    const outPath = path.join(tmpDir, 'notecove-mcp.mcpb');
    await buildMcpbPackage({ bundlePath: fakeBundlePath, outputPath: outPath });

    // Extract manifest.json from zip
    const manifestJson = execFileSync('unzip', ['-p', outPath, 'manifest.json'], {
      encoding: 'utf-8',
    });
    const manifest = JSON.parse(manifestJson) as unknown;

    expect(manifest).toMatchObject({
      manifest_version: '0.1',
      name: expect.any(String),
      version: expect.any(String),
      server: {
        type: 'node',
        entry_point: 'server/cli.cjs',
        mcp_config: {
          command: 'node',
          args: expect.arrayContaining([expect.stringContaining('${__dirname}')]),
        },
      },
    });
  });

  it('includes icon.png in zip when icon file is present', async () => {
    // Create a fake bundle and a fake icon in the expected repo structure
    const fakeBundlePath = path.join(tmpDir, 'cli.cjs');
    fs.writeFileSync(fakeBundlePath, '// fake bundle');

    // Create packages/desktop/icons/icon.png in tmpDir to simulate repo layout
    const iconDir = path.join(tmpDir, 'packages', 'desktop', 'icons');
    fs.mkdirSync(iconDir, { recursive: true });
    const fakeIconPath = path.join(iconDir, 'icon.png');
    fs.writeFileSync(fakeIconPath, Buffer.from([0x89, 0x50, 0x4e, 0x47])); // PNG magic bytes

    // Point process.argv[1] at a path inside tmpDir so findIconPath walks up to tmpDir
    const origArgv1 = process.argv[1];
    process.argv[1] = path.join(tmpDir, 'dist-bundle', 'cli.cjs');
    // Also create dist-bundle/cli.cjs so findBundlePath would work if called
    fs.mkdirSync(path.join(tmpDir, 'dist-bundle'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'dist-bundle', 'cli.cjs'), '// bundle');

    try {
      const outPath = path.join(tmpDir, 'notecove-mcp.mcpb');
      await buildMcpbPackage({ bundlePath: fakeBundlePath, outputPath: outPath });

      const listing = execFileSync('unzip', ['-l', outPath], { encoding: 'utf-8' });
      expect(listing).toContain('icon.png');

      const manifestJson = execFileSync('unzip', ['-p', outPath, 'manifest.json'], {
        encoding: 'utf-8',
      });
      const manifest = JSON.parse(manifestJson) as { icon?: string };
      expect(manifest.icon).toBe('icon.png');
    } finally {
      process.argv[1] = origArgv1;
    }
  });
});
