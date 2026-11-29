import { sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';

export interface WhoamiView {
  target: TargetLabel;
  name: string;
  accessLevel: 'user' | 'system_admin';
  authMethod: string | null;
  canManageApplications: boolean;
}

const LABEL_WIDTH = 20;

/** Five fixed rows. Target first so captured stdout is complete without the stderr banner. */
export function renderWhoami(view: WhoamiView): string[] {
  return [
    row('Target', view.target),
    row('Name', sanitizeInline(view.name)),
    row('Access level', view.accessLevel),
    row('Auth method', view.authMethod === null ? '-' : sanitizeInline(view.authMethod)),
    row('applications:manage', view.canManageApplications ? 'yes' : 'no'),
  ];
}

function row(label: string, value: string): string {
  return `${label.padEnd(LABEL_WIDTH)}${value}`;
}
