/**
 * Pure generators for the systemd (Linux) and launchd (macOS) service unit files that
 * run the headless daemon. Both are installed at user level (`systemctl --user`,
 * `~/Library/LaunchAgents/`), not system level — `install-headless` has only whatever
 * SSH access it logged in with, not passwordless sudo. See plans/install-headless/PLAN.md
 * design decision 7 for the lingering/login-session tradeoffs that follow from that.
 */

export interface ServiceUnitOptions {
  /** Absolute path to the `notecove-headless` binary on the remote. */
  binaryPath: string;
  /** Absolute path to the daemon's `--data-dir` on the remote. */
  dataDir: string;
  /** Profile id to pass as `--profile`. */
  profile: string;
}

export function generateSystemdUnit(opts: ServiceUnitOptions): string {
  const execStart = `${quoteShell(opts.binaryPath)} --data-dir ${quoteShell(opts.dataDir)} --profile ${quoteShell(opts.profile)}`;
  return [
    '[Unit]',
    'Description=NoteCove headless daemon',
    'After=network-online.target',
    '',
    '[Service]',
    'Type=simple',
    `ExecStart=${execStart}`,
    'Restart=on-failure',
    'RestartSec=5',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

function quoteShell(value: string): string {
  return `"${value}"`;
}

export function generateLaunchdPlist(opts: ServiceUnitOptions): string {
  const args = [opts.binaryPath, '--data-dir', opts.dataDir, '--profile', opts.profile];
  const argsXml = args.map((a) => `    <string>${xmlEscape(a)}</string>`).join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    '  <string>com.notecove.headless</string>',
    '  <key>ProgramArguments</key>',
    '  <array>',
    argsXml,
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
