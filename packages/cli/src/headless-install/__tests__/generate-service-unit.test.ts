import { generateSystemdUnit, generateLaunchdPlist } from '../generate-service-unit';

const baseOpts = {
  binaryPath: '/home/me/.notecove/headless/current/notecove-headless',
  dataDir: '/home/me/.notecove/headless/data',
  profile: 'default',
};

describe('generateSystemdUnit', () => {
  it('generates the expected unit content', () => {
    const unit = generateSystemdUnit(baseOpts);
    expect(unit).toBe(
      [
        '[Unit]',
        'Description=NoteCove headless daemon',
        'After=network-online.target',
        '',
        '[Service]',
        'Type=simple',
        'ExecStart="/home/me/.notecove/headless/current/notecove-headless" --data-dir "/home/me/.notecove/headless/data" --profile "default"',
        'Restart=on-failure',
        'RestartSec=5',
        '',
        '[Install]',
        'WantedBy=default.target',
        '',
      ].join('\n')
    );
  });

  it('quotes paths/profile values containing spaces', () => {
    const unit = generateSystemdUnit({
      binaryPath: '/home/me/My Notecove/notecove-headless',
      dataDir: '/home/me/Notecove Data',
      profile: 'work profile',
    });
    expect(unit).toContain('ExecStart="/home/me/My Notecove/notecove-headless"');
    expect(unit).toContain('--data-dir "/home/me/Notecove Data"');
    expect(unit).toContain('--profile "work profile"');
  });
});

describe('generateLaunchdPlist', () => {
  it('generates the expected plist content', () => {
    const plist = generateLaunchdPlist(baseOpts);
    expect(plist).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(plist).toContain('<key>Label</key>');
    expect(plist).toContain('<string>com.notecove.headless</string>');
    expect(plist).toContain('<key>ProgramArguments</key>');
    expect(plist).toContain(
      '<string>/home/me/.notecove/headless/current/notecove-headless</string>'
    );
    expect(plist).toContain('<string>--data-dir</string>');
    expect(plist).toContain('<string>/home/me/.notecove/headless/data</string>');
    expect(plist).toContain('<string>--profile</string>');
    expect(plist).toContain('<string>default</string>');
    expect(plist).toContain('<key>RunAtLoad</key>');
    expect(plist).toContain('<key>KeepAlive</key>');
  });

  it('XML-escapes path/profile values containing special characters', () => {
    const plist = generateLaunchdPlist({
      binaryPath: '/Users/me/notecove & co/notecove-headless',
      dataDir: '/Users/me/data',
      profile: 'default',
    });
    expect(plist).toContain('<string>/Users/me/notecove &amp; co/notecove-headless</string>');
    expect(plist).not.toContain('notecove & co');
  });
});
