import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { listCommand } from './list';
import { showCommand } from './show';
import { createCommand, deleteCommand, updateCommand } from './write';
import type { ModuleSpec } from '../../core/registry';

export const programmeCandidatesModule: ModuleSpec = {
  name: 'programme-candidates',
  summary: 'List, show, create, update and delete candidates.',
  commands: [listCommand, showCommand, createCommand, updateCommand, deleteCommand],
  helpFooter: [
    `Needs ${DIRECTORY_MANAGE_PERMISSION}.`,
    'A candidate is a contact with the candidate role and JCEP batch tags.',
    'Use member IDs, for example M00001.',
    'Writes need --dev or --prod. Contact writes skip the reference write gate.',
    'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
    'Delete ends the candidate role and keeps batch tags.',
  ],
};
