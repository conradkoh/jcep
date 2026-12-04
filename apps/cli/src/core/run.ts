import { parseInvocation } from './argv';
import type { Invocation, InvocationGlobals } from './argv';
import {
  banner,
  internal as internalLine,
  targetNotConfigured,
  usageConfirmationRequired,
  usageTargetConflict,
  usageTargetRequired,
} from './copy';
import { failEnvelope, okEnvelope, writeEnvelope } from './envelope';
import { CliFailure } from './failure';
import { moduleHelp, rootHelp } from './help';
import { createProgress } from './progress';
import type { CommandContext, CommandResult, CommandSpec, ModuleSpec } from './registry';
import { EXIT_CODE_BY_ERROR, TARGET_LABEL } from './types';
import type { CommandId, Deployment, DeploymentResolution, ExitCode, Target } from './types';
import type { Clock } from '../ports/Clock';
import type { CredentialStore } from '../ports/CredentialStore';
import type { JcepBackend } from '../ports/JcepBackend';
import type { TerminalPort } from '../ports/TerminalPort';

/** Everything the dispatcher touches outside pure parsing. Tests substitute fakes here. */
export interface CliDeps {
  modules: readonly ModuleSpec[];
  resolveDeployment(target: Target): DeploymentResolution;
  createBackend(deployment: Deployment): JcepBackend;
  credentials: CredentialStore;
  createTerminal(options: { json: boolean }): TerminalPort;
  clock: Clock;
  readInput(path: string): Promise<string>;
}

/** The per-invocation state shared by the steps after parsing. */
interface Session {
  terminal: TerminalPort;
  json: boolean;
  deps: CliDeps;
}

/**
 * The dispatcher. Its step order is contractual: no step before the deployment lookup creates a
 * backend or reads credentials. Policy failures exit before any dependency call.
 */
// fallow-ignore-next-line complexity
export async function run(argv: readonly string[], deps: CliDeps): Promise<ExitCode> {
  // 1. Decide JSON mode and create the terminal.
  const json = argv.includes('--json');
  const session: Session = { terminal: deps.createTerminal({ json }), json, deps };

  // 2. Parse. Help goes to stdout with exit 0; parse failures render with no target.
  const parsed = parseInvocation(argv, deps.modules);
  if (parsed instanceof CliFailure) {
    return renderFailure(session, null, 'unknown', parsed);
  }
  if (parsed.kind !== 'command') return printHelp(session, parsed);

  const { spec, commandId, input, global: globals } = parsed;

  // 3 to 5. Target conflict, target required and confirmation required, before any dependency.
  const policyFailure = checkPolicy(spec, globals, commandId, session.terminal.isInteractive);
  if (policyFailure !== null) return renderFailure(session, null, commandId, policyFailure);

  // An offline command runs before any banner, deployment, backend or credential step.
  if (spec.offline === true) {
    return execute(session, null, commandId, () => spec.run(deps.modules));
  }

  // 6. Human mode names the target on stderr before anything else happens.
  const target: Target = globals.dev ? 'dev' : 'prod';
  if (!json && spec.targetBanner !== false) {
    session.terminal.err(banner(TARGET_LABEL[target]));
  }

  // 7. Resolve the deployment. A failure keeps the resolved target so JSON names it.
  const resolution = deps.resolveDeployment(target);
  if (!resolution.configured) {
    const failure = new CliFailure(
      'TARGET_NOT_CONFIGURED',
      targetNotConfigured(TARGET_LABEL[target], resolution.missing),
      { details: { missing: resolution.missing } }
    );
    return renderFailure(session, target, commandId, failure);
  }

  // 8 and 9. Only now create the backend, then run the command and render its result.
  const ctx = buildContext({
    session,
    target,
    commandId,
    globals,
    deployment: resolution.deployment,
  });
  return execute(session, target, commandId, () => spec.run(ctx, input));
}

/** Refusals that need no deployment: both target flags, a write with no target, and an unconfirmed write. */
// fallow-ignore-next-line complexity
function checkPolicy(
  spec: CommandSpec,
  globals: InvocationGlobals,
  commandId: CommandId,
  interactive: boolean
): CliFailure | null {
  if (globals.dev && globals.prod) {
    return new CliFailure('USAGE_TARGET_CONFLICT', usageTargetConflict());
  }
  if (!spec.changesData) return null;
  if (!globals.dev && !globals.prod) {
    return new CliFailure('USAGE_TARGET_REQUIRED', usageTargetRequired(commandId));
  }
  if (!globals.yes && !interactive) {
    return new CliFailure('USAGE_CONFIRMATION_REQUIRED', usageConfirmationRequired(commandId));
  }
  return null;
}

function printHelp(session: Session, parsed: Invocation): ExitCode {
  const lines =
    parsed.kind === 'help-module' ? moduleHelp(parsed.module) : rootHelp(session.deps.modules);
  for (const line of lines) session.terminal.out(line);
  return 0;
}

function buildContext(options: {
  session: Session;
  target: Target;
  commandId: CommandId;
  globals: InvocationGlobals;
  deployment: Deployment;
}): CommandContext {
  const { session, target, commandId, globals, deployment } = options;
  const { terminal, json, deps } = session;
  const interactive = terminal.isInteractive;
  return {
    command: commandId,
    target,
    targetLabel: TARGET_LABEL[target],
    devFlag: target === 'dev' ? ' --dev' : '',
    deployment,
    backend: deps.createBackend(deployment),
    credentials: deps.credentials,
    terminal,
    clock: deps.clock,
    json,
    interactive,
    yes: globals.yes,
    readInput: deps.readInput,
    note: (line) => {
      if (!json) terminal.err(line);
    },
    withProgress: createProgress(terminal, deps.clock, json),
  };
}

/** Runs one command body and renders its success or failure. Shared by deployed and offline commands. */
// fallow-ignore-next-line complexity
async function execute(
  session: Session,
  target: Target | null,
  commandId: CommandId,
  work: () => Promise<CommandResult>
): Promise<ExitCode> {
  try {
    const result = await work();
    if (session.json) {
      writeEnvelope(session.terminal, okEnvelope(target, commandId, result.data));
    } else {
      for (const line of result.stdout) session.terminal.out(line);
    }
    return 0;
  } catch (error) {
    // Only a CliFailure is shown as written; any other throw becomes a fixed INTERNAL line.
    const failure =
      error instanceof CliFailure ? error : new CliFailure('INTERNAL', internalLine());
    return renderFailure(session, target, commandId, failure);
  }
}

function renderFailure(
  session: Session,
  target: Target | null,
  command: CommandId | 'unknown',
  failure: CliFailure
): ExitCode {
  const { terminal, json } = session;
  if (json) {
    writeEnvelope(terminal, failEnvelope(target, command, failure));
  } else {
    terminal.err(failure.line);
    for (const extra of failure.options.followUp ?? []) terminal.err(extra);
  }
  return EXIT_CODE_BY_ERROR[failure.code];
}
