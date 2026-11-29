import { describe, expect, it } from 'vitest';

import { moduleHelp, rootHelp } from '../../src/core/help';
import { authModule } from '../../src/modules/auth';
import {
  checkingLogin,
  loginAlready,
  loginDisabled,
  loginExpired,
  loginForceFailed,
  loginForceSigningOut,
  loginGuide,
  loginInvalidCode,
  loginNoPermission,
  loginPrompt,
  loginProgress,
  loginRateLimited,
  loginSaveFailed,
  loginSavedIdentityFailed,
  loginStaleStored,
  loginSuccess,
  loginUnreachable,
  loginUserMissing,
  loginValidity,
  logoutNone,
  logoutSuccess,
  logoutUnreachable,
  logoutUnreachableHint,
  signingOut,
  usageCodeEmpty,
  usageCodeRequired,
} from '../../src/modules/auth/copy';
import { renderWhoami } from '../../src/modules/auth/render';

describe('auth copy', () => {
  it('matches the terminal contract byte for byte', () => {
    expect(loginGuide()).toBe(
      'Generate a code from your Profile settings on your logged-in device ("Generate Login Code").'
    );
    expect(loginValidity()).toBe('Codes are case-insensitive and valid for 1 minute.');
    expect(loginPrompt()).toBe('Login code (8 characters, dash optional): ');
    expect(loginProgress('production')).toBe('Verifying login code with production...');
    expect(checkingLogin('dev')).toBe('Checking login on dev...');
    expect(signingOut('production')).toBe('Signing out of production...');
    expect(loginAlready('production', 'Jane Tan', 'user')).toBe(
      'Already logged in to production as Jane Tan (user). Use --force to log in again.'
    );
    expect(loginStaleStored('production', 'session_not_found')).toBe(
      'Stored login for production is no longer valid (session not found). Logging in again.'
    );
    expect(loginForceSigningOut('production')).toBe(
      'Signing out the existing production login first.'
    );
    expect(loginForceFailed('production')).toBe(
      'Warning: could not sign out the previous production login. It may still be active.'
    );
    expect(loginSuccess('production', 'Jane Tan', 'system_admin')).toBe(
      'Logged in to production as Jane Tan (system_admin).'
    );
    expect(loginNoPermission()).toBe(
      'Warning: this account does not have applications:manage. Application commands will return forbidden.'
    );
    expect(loginInvalidCode()).toBe(
      'Error: Invalid login code. Generate a new code and try again.'
    );
    expect(loginExpired()).toBe(
      'Error: This login code has expired. Generate a new code and try again.'
    );
    expect(loginRateLimited(30)).toBe(
      'Error: Too many failed login attempts. Try again in 30 seconds.'
    );
    expect(loginUserMissing()).toBe('Error: The account for this login code no longer exists.');
    expect(loginDisabled('dev')).toBe(
      'Error: Login is disabled on dev. Your login code was not used.'
    );
    expect(loginUnreachable('production')).toBe(
      'Error: Could not reach production. No login was saved.'
    );
    expect(loginSavedIdentityFailed('production', '')).toBe(
      'Error: Login saved for production, but the account check failed. Run: pnpm jcep auth whoami'
    );
    expect(loginSavedIdentityFailed('dev', ' --dev')).toBe(
      'Error: Login saved for dev, but the account check failed. Run: pnpm jcep auth whoami --dev'
    );
    expect(loginSaveFailed('production', true)).toBe(
      'Error: Could not save the login for production on this machine. The server session was signed out, so no login is stored.'
    );
    expect(loginSaveFailed('production', false)).toBe(
      'Error: Could not save the login for production on this machine. The server session may still be active. Ask the project owner to revoke it.'
    );
    expect(logoutSuccess('production')).toBe('Logged out of production.');
    expect(logoutNone('dev')).toBe('Not logged in to dev.');
    expect(logoutUnreachable('production')).toBe(
      'Error: Could not reach production. The stored login for production was removed from this machine.'
    );
    expect(logoutUnreachableHint()).toBe(
      'The server session may still be active. Ask the project owner to revoke it.'
    );
    expect(usageCodeRequired()).toBe(
      'Error: A login code is required. Run in a terminal to be asked for it, or pass --code <code>.'
    );
    expect(usageCodeEmpty()).toBe('Error: No login code entered. Nothing was stored.');
  });

  it('sanitises a backend-supplied name', () => {
    expect(loginSuccess('production', '\u001b[31mJane\nTan', 'user')).toBe(
      'Logged in to production as Jane Tan (user).'
    );
  });
});

describe('auth render', () => {
  it('prints five rows with the target first and a 20-column label column', () => {
    expect(
      renderWhoami({
        target: 'production',
        name: 'Jane Tan',
        accessLevel: 'user',
        authMethod: 'login_code',
        canManageApplications: true,
      })
    ).toEqual([
      'Target              production',
      'Name                Jane Tan',
      'Access level        user',
      'Auth method         login_code',
      'applications:manage yes',
    ]);
  });

  it('prints a dash for a missing auth method and sanitises the name', () => {
    const lines = renderWhoami({
      target: 'dev',
      name: '\u001b[31mBen Lim',
      accessLevel: 'system_admin',
      authMethod: null,
      canManageApplications: false,
    });
    expect(lines[1]).toBe('Name                Ben Lim');
    expect(lines[3]).toBe('Auth method         -');
    expect(lines[4]).toBe('applications:manage no');
  });
});

describe('auth module help', () => {
  it('reproduces the module help screen', () => {
    expect(moduleHelp(authModule)).toEqual([
      'Usage: pnpm jcep auth <command> [options]',
      '',
      'Commands:',
      '  login                Log in with a login code from the webapp.',
      '      --code <code>    Use this code instead of the prompt.',
      '                       Visible in shell history. Prefer the prompt.',
      '      --force          Sign out the stored login first, then log in.',
      '  logout               Sign out and remove the stored login.',
      '  whoami               Show who you are on the target.',
      '',
      'Each target (--prod or --dev) has its own stored login.',
    ]);
  });

  it('adds the auth module to root help', () => {
    expect(rootHelp([authModule])).toContain(
      '  auth            Log in, log out, and show who you are.'
    );
  });

  it('declares auth commands as non-writes, with whoami suppressing the banner', () => {
    const commands = new Map(authModule.commands.map((command) => [command.name, command]));
    expect([...commands.keys()]).toEqual(['login', 'logout', 'whoami']);
    expect(commands.get('login')?.changesData).toBe(false);
    expect(commands.get('logout')?.changesData).toBe(false);
    expect(commands.get('whoami')?.changesData).toBe(false);
    expect(commands.get('whoami')?.targetBanner).toBe(false);
    expect(commands.get('login')?.flags?.map((flag) => flag.name)).toEqual(['--code', '--force']);
  });
});
