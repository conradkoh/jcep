import { loginCommand } from './login';
import { logoutCommand } from './logout';
import { whoamiCommand } from './whoami';
import type { ModuleSpec } from '../../core/registry';

export const authModule: ModuleSpec = {
  name: 'auth',
  summary: 'Log in, log out, and show who you are.',
  commands: [loginCommand, logoutCommand, whoamiCommand],
  helpFooter: ['Each target (--prod or --dev) has its own stored login.'],
};
