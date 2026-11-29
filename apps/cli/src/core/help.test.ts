import { describe, expect, it } from 'vitest';

import { moduleHelp, rootHelp } from './help';
import { fixtureModule, secondFixtureModule } from '../../tests/support/fixtureModule';

describe('rootHelp', () => {
  it('renders the fixed root help byte for byte when no modules are registered', () => {
    expect(rootHelp([])).toEqual([
      'Usage: pnpm jcep <module> <command> [options]',
      '',
      'JCEP operator CLI. Production is the default target for reads.',
      'Writes need an explicit --prod or --dev.',
      'Agents: run "pnpm -s jcep ..." so pnpm prints nothing extra.',
      '',
      'Global options:',
      '  --prod          Target production. Default for reads.',
      '  --dev           Target the dev deployment, with its own stored login.',
      '  --json          Print one JSON line on stdout. Nothing on stderr.',
      '  --yes           Skip the write confirmation. Archive and unarchive only.',
      '  -h, --help      Show help.',
      '',
      'Run "pnpm jcep <module> --help" for a module\'s commands.',
    ]);
  });

  it('lists registered modules between the intro and the global options', () => {
    const lines = rootHelp([fixtureModule, secondFixtureModule]);
    const start = lines.indexOf('Modules:');
    expect(start).toBeGreaterThan(-1);
    expect(lines.slice(start, start + 5)).toEqual([
      'Modules:',
      '  widgets         Fixture module for dispatcher tests.',
      '  gadgets         Second fixture module for isolation tests.',
      '',
      'Global options:',
    ]);
  });
});

describe('moduleHelp', () => {
  it('renders the fixture module help byte for byte', () => {
    expect(moduleHelp(fixtureModule)).toEqual([
      'Usage: pnpm jcep widgets <command> [options]',
      '',
      'Commands:',
      '  read                 Read widgets.',
      '      --limit <n>      Limit the rows.',
      '  write <widgetId>     Write one widget.',
      '  quiet                Read without the target banner.',
      '',
      'Fixture module for tests.',
    ]);
  });

  it('keeps every help line within 80 columns', () => {
    const lines = [
      ...rootHelp([fixtureModule, secondFixtureModule]),
      ...moduleHelp(fixtureModule),
      ...moduleHelp(secondFixtureModule),
    ];
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(80);
    }
  });
});
