import {
  DIFF_SOURCE_RATIONALE,
  diffSourceCommand,
  diffSourceRequirement,
} from '../diff/diff-source-hint';

describe('diffSourceCommand', () => {
  it('returns the generic form with no id', () => {
    expect(diffSourceCommand()).toBe('notecove note show --format markdown --raw');
  });

  it('interpolates a real id', () => {
    expect(diffSourceCommand('abc123')).toBe('notecove note show abc123 --format markdown --raw');
  });

  it('interpolates a placeholder like <id>', () => {
    expect(diffSourceCommand('<id>')).toBe('notecove note show <id> --format markdown --raw');
  });
});

describe('diffSourceRequirement', () => {
  it('embeds the generic command and the rationale', () => {
    const requirement = diffSourceRequirement();
    expect(requirement).toContain(diffSourceCommand());
    expect(requirement).toContain(DIFF_SOURCE_RATIONALE);
  });
});
