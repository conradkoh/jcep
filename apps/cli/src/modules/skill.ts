import type { CommandResult, CommandSpec, ModuleSpec } from '../core/registry';

const DOCS_PATH = 'docs/workspace-cli.md';

/** Static guide text. Module names and summaries come from the registry at run time, not from here. */
const GUIDE_HEADER: readonly string[] = [
  'JCEP operator guide',
  '',
  'Run every command from the repository root as: pnpm -s jcep <module> <command>',
  'Add --dev or --prod to choose the target. Add --json for one JSON envelope on stdout.',
  'Reads target production by default.',
];

const PERMISSIONS: readonly string[] = [
  'Permissions',
  '  applications          applications:manage',
  '  contacts              directory:manage; --tag repeats for active tags',
  '  rotations             rotations:manage',
  '  review-forms          reviews:manage for list, show, create and update',
  '                        rotations:manage for link',
  '  programme-candidates  directory:manage',
  '  age-groups            settings:read for reads, settings:write for writes',
  '  review-questions      reviews:manage',
  '  programme-schedule    settings:read for reads, settings:write for writes',
  '  programme-content     settings:read for reads, settings:write for writes',
  '  reference-contracts   settings:read',
];

const WRITES: readonly string[] = [
  'Writes',
  '  Name the target on every write: --dev or --prod. A write with no target is refused.',
  '  A write asks you to type y or yes. Add --yes only when the task asks for the change.',
  '  Without a terminal, every write needs --yes.',
  '  Roster and review form writes skip the reference write gate.',
  '  Reference data writes need the deployment flag JCEP_REFERENCE_WRITES_ENABLED=true.',
];

const EXAMPLES: readonly string[] = [
  'Examples',
  '  Safe dev read:       pnpm -s jcep rotations list --dev --json',
  '  Login prompt:        pnpm -s jcep auth login --dev',
  '  Read after write:    pnpm -s jcep rotations show <rotationId> --dev --json',
  '  Dev roster write:    pnpm -s jcep rotations participants add ROTATION_ID --application APPLICATION_ID --age-group RK --dev --yes --json',
  '  Replace ROTATION_ID and APPLICATION_ID with IDs from dev.',
];

/**
 * Prints the operator guide. It is offline: it reads no credential, resolves no deployment and
 * creates no backend. The JSON form is one envelope with a null target.
 */
function guideLines(modules: readonly ModuleSpec[]): string[] {
  const moduleLines = [
    'Modules',
    ...modules.map((module) => `  ${module.name.padEnd(20)} ${module.summary}`),
  ];
  return [
    ...GUIDE_HEADER,
    '',
    ...moduleLines,
    '',
    ...PERMISSIONS,
    '',
    ...WRITES,
    '',
    ...EXAMPLES,
    '',
    `Full reference: ${DOCS_PATH}`,
  ];
}

const activateCommand: CommandSpec = {
  name: 'activate',
  summary: 'Print the operator guide. No login needed.',
  helpLines: ['Run this before your first JCEP command.'],
  offline: true,
  changesData: false,
  targetBanner: false,
  run: async (modules: readonly ModuleSpec[]): Promise<CommandResult> => {
    const lines = guideLines(modules);
    return { data: { lines }, stdout: lines };
  },
};

export const skillModule: ModuleSpec = {
  name: 'skill',
  summary: 'Operator guide for the JCEP command-line interface.',
  commands: [activateCommand],
  helpFooter: ['No login is needed. The guide prints without contacting a deployment.'],
};
