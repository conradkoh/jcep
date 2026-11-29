import type { ModuleSpec } from '../../src/core/registry';

/** Fixture module for dispatcher tests. Its write command inherits the target/confirmation rules. */
export const fixtureModule: ModuleSpec = {
  name: 'widgets',
  summary: 'Fixture module for dispatcher tests.',
  commands: [
    {
      name: 'read',
      summary: 'Read widgets.',
      flags: [{ name: '--limit', value: { placeholder: 'n' }, summary: 'Limit the rows.' }],
      changesData: false,
      run: async () => ({ data: { read: true }, stdout: ['Widgets: 0'] }),
    },
    {
      name: 'write',
      summary: 'Write one widget.',
      positional: { name: 'widgetId', label: 'widget ID' },
      changesData: true,
      run: async (_ctx, input) => ({
        data: { widgetId: input.positional },
        stdout: [`Wrote ${input.positional}`],
      }),
    },
    {
      name: 'quiet',
      summary: 'Read without the target banner.',
      targetBanner: false,
      changesData: false,
      run: async () => ({ data: { quiet: true }, stdout: ['Quiet.'] }),
    },
  ],
  helpFooter: ['Fixture module for tests.'],
};

/** Second fixture module, used to prove that registering a module leaves other modules untouched. */
export const secondFixtureModule: ModuleSpec = {
  name: 'gadgets',
  summary: 'Second fixture module for isolation tests.',
  commands: [
    {
      name: 'read',
      summary: 'Read gadgets.',
      changesData: false,
      run: async () => ({ data: { read: true }, stdout: ['Gadgets: 0'] }),
    },
  ],
  helpFooter: ['Second fixture module.'],
};
