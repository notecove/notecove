import { Command } from 'commander';
import { userOption } from '../options';

function makeCmd(): Command {
  // exitOverride causes Commander to throw CommanderError instead of calling process.exit,
  // making errors easily testable without mocking process.exit.
  const cmd = new Command('test').exitOverride();
  cmd.addOption(userOption());
  cmd.action(() => {});
  return cmd;
}

describe('userOption', () => {
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  it('returns the user value when valid', async () => {
    const cmd = makeCmd();
    let captured: string | undefined;
    cmd.action((opts) => {
      captured = opts.user;
    });
    await cmd.parseAsync(['node', 'test', '--user', 'Alice']);
    expect(captured).toBe('Alice');
  });

  it('exits via stderr when --user is missing', async () => {
    const cmd = makeCmd();
    await expect(cmd.parseAsync(['node', 'test'])).rejects.toThrow("required option '--user");
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
  });

  it('exits via stderr when --user is empty string', async () => {
    const cmd = makeCmd();
    await expect(cmd.parseAsync(['node', 'test', '--user', ''])).rejects.toThrow(
      'value cannot be blank'
    );
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
  });

  it('exits via stderr when --user is whitespace only', async () => {
    const cmd = makeCmd();
    await expect(cmd.parseAsync(['node', 'test', '--user', '   '])).rejects.toThrow(
      'value cannot be blank'
    );
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
  });
});
