import { describe, expect, it } from 'vitest';

import { parseInvocation } from './argv';
import { CliFailure } from './failure';
import { fixtureModule } from '../../tests/support/fixtureModule';

const modules = [fixtureModule];

const repeatableModules = [
  {
    ...fixtureModule,
    commands: fixtureModule.commands.map((command) => ({
      ...command,
      flags: [
        {
          name: '--tag' as const,
          value: { placeholder: 'ns:value' },
          summary: 'Tag.',
          repeatable: true as const,
        },
      ],
    })),
  },
];

function expectFailure(result: unknown, code: string, line: string): void {
  expect(result).toBeInstanceOf(CliFailure);
  const failure = result as CliFailure;
  expect(failure.code).toBe(code);
  expect(failure.line).toBe(line);
}

describe('parseInvocation: root and module help', () => {
  it.each([[[]], [['--help']], [['-h']]])('root help for %j', (argv) => {
    const result = parseInvocation(argv, modules);
    expect(result).toMatchObject({ kind: 'help-root' });
  });

  it('unknown module fails with copy that never echoes the word, even with --help', () => {
    const bare = parseInvocation(['nosuch'], modules);
    expectFailure(bare, 'USAGE_UNKNOWN_COMMAND', 'Error: Unknown module. Run: pnpm jcep --help');
    expect((bare as CliFailure).line).not.toContain('nosuch');
    const withHelp = parseInvocation(['nosuch', '--help'], modules);
    expectFailure(
      withHelp,
      'USAGE_UNKNOWN_COMMAND',
      'Error: Unknown module. Run: pnpm jcep --help'
    );
    expect((withHelp as CliFailure).line).not.toContain('nosuch');
  });

  it.each([[['widgets']], [['widgets', '--help']], [['widgets', 'read', '-h']]])(
    'module help for %j',
    (argv) => {
      const result = parseInvocation(argv, modules);
      expect(result).toMatchObject({ kind: 'help-module', module: { name: 'widgets' } });
    }
  );

  it('unknown command fails with the module-specific copy and no echoed word', () => {
    const result = parseInvocation(['widgets', 'nope'], modules);
    expectFailure(
      result,
      'USAGE_UNKNOWN_COMMAND',
      'Error: Unknown command for "widgets". Run: pnpm jcep widgets --help'
    );
    expect((result as CliFailure).line).not.toContain('nope');
  });
});

describe('parseInvocation: commands and globals', () => {
  it('parses a write with positional and global flags in any order', () => {
    const result = parseInvocation(
      ['widgets', 'write', 'abc', '--yes', '--json', '--dev'],
      modules
    );
    expect(result).toMatchObject({
      kind: 'command',
      commandId: 'widgets.write',
      input: { positional: 'abc' },
      global: { dev: true, prod: false, json: true, yes: true },
    });
    if (!(result instanceof CliFailure) && result.kind === 'command') {
      expect(result.input.flags.size).toBe(0);
    }
  });

  it('reads a value flag in space form and = form', () => {
    for (const argv of [
      ['widgets', 'read', '--limit', '5'],
      ['widgets', 'read', '--limit=5'],
    ]) {
      const result = parseInvocation(argv, modules);
      expect(result).toMatchObject({ kind: 'command' });
      if (!(result instanceof CliFailure) && result.kind === 'command') {
        expect(result.input.flags.get('--limit')).toBe('5');
      }
    }
  });

  it('keeps the last occurrence of a repeated value flag', () => {
    const result = parseInvocation(['widgets', 'read', '--limit', '1', '--limit', '2'], modules);
    if (!(result instanceof CliFailure) && result.kind === 'command') {
      expect(result.input.flags.get('--limit')).toBe('2');
    } else {
      throw new Error('expected a command invocation');
    }
  });

  it('joins the values of a repeatable flag with a comma', () => {
    for (const argv of [
      ['widgets', 'read', '--tag', 'a', '--tag', 'b'],
      ['widgets', 'read', '--tag=a', '--tag', 'b'],
    ]) {
      const result = parseInvocation(argv, repeatableModules);
      if (!(result instanceof CliFailure) && result.kind === 'command') {
        expect(result.input.flags.get('--tag')).toBe('a,b');
      } else {
        throw new Error('expected a command invocation');
      }
    }
  });

  it('a value flag without a value is a usage error', () => {
    expectFailure(
      parseInvocation(['widgets', 'read', '--limit'], modules),
      'USAGE_INVALID_ARGUMENT',
      'Error: --limit needs a value. Run: pnpm jcep widgets --help'
    );
  });

  it('an unknown flag names the command but never echoes the flag', () => {
    const result = parseInvocation(['widgets', 'read', '--nope'], modules);
    expectFailure(
      result,
      'USAGE_FLAG_NOT_FOR_COMMAND',
      'Error: Unknown option for "widgets.read". Run: pnpm jcep widgets --help'
    );
    expect((result as CliFailure).line).not.toContain('nope');
  });

  it('--yes on a read command is rejected', () => {
    expectFailure(
      parseInvocation(['widgets', 'read', '--yes'], modules),
      'USAGE_FLAG_NOT_FOR_COMMAND',
      'Error: --yes does not apply to widgets.read. Run: pnpm jcep widgets --help'
    );
  });

  it('a flag placed before the command token is rejected without echoing it', () => {
    for (const argv of [
      ['widgets', '--limit', 'read'],
      ['widgets', '--limit=3', 'read'],
    ]) {
      const result = parseInvocation(argv, modules);
      expectFailure(
        result,
        'USAGE_FLAG_NOT_FOR_COMMAND',
        'Error: Unknown option for "widgets.read". Run: pnpm jcep widgets --help'
      );
      expect((result as CliFailure).line).not.toContain('--limit');
    }
  });

  it('an extra positional is rejected without echoing it', () => {
    const result = parseInvocation(['widgets', 'read', 'extra'], modules);
    expectFailure(
      result,
      'USAGE_INVALID_ARGUMENT',
      'Error: Unexpected argument for widgets.read. Run: pnpm jcep widgets --help'
    );
    expect((result as CliFailure).line).not.toContain('extra');
  });

  it('a second positional on write is rejected without echoing either value', () => {
    const result = parseInvocation(['widgets', 'write', 'a', 'b'], modules);
    expect(result).toBeInstanceOf(CliFailure);
    const line = (result as CliFailure).line;
    expect(line.startsWith('Error: Unexpected argument for widgets.write.')).toBe(true);
    expect(line).not.toMatch(/\ba\b/);
    expect(line).not.toMatch(/\bb\b/);
  });

  it('a missing positional names the label and usage', () => {
    expectFailure(
      parseInvocation(['widgets', 'write'], modules),
      'USAGE_INVALID_ARGUMENT',
      'Error: Missing widget ID. Run: pnpm jcep widgets write <widgetId>'
    );
  });

  it('a global boolean written with =value is invalid', () => {
    expectFailure(
      parseInvocation(['--json=1'], modules),
      'USAGE_INVALID_ARGUMENT',
      'Error: Unexpected argument for unknown. Run: pnpm jcep <module> --help'
    );
  });

  it('never echoes an ANSI-bearing unknown module', () => {
    const result = parseInvocation(['\u001b[31mevil'], modules);
    expect(result).toBeInstanceOf(CliFailure);
    expect((result as CliFailure).line).not.toContain('\u001b');
  });
});
