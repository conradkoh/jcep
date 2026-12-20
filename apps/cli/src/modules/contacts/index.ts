import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { listCommand } from './list';
import { showCommand } from './show';
import {
  archiveCommand,
  createCommand,
  linkAccountCommand,
  unarchiveCommand,
  unlinkAccountCommand,
  updateCommand,
} from './write';
import type { ModuleSpec } from '../../core/registry';

export const contactsModule: ModuleSpec = {
  name: 'contacts',
  summary: 'List, show, create, update, archive, link directory contacts.',
  commands: [
    listCommand,
    showCommand,
    createCommand,
    updateCommand,
    archiveCommand,
    unarchiveCommand,
    linkAccountCommand,
    unlinkAccountCommand,
  ],
  helpFooter: [
    `Needs ${DIRECTORY_MANAGE_PERMISSION}.`,
    'Writes need --dev or --prod. Contact writes skip the reference write gate.',
    'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
    'Use member IDs, for example M00001.',
    'There is no delete command. Archive a contact instead.',
  ],
};
