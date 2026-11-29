import { listCommand } from './list';
import { showCommand } from './show';
import { summaryCommand } from './summary';
import { archiveCommand, unarchiveCommand } from './write';
import type { ModuleSpec } from '../../core/registry';

export const applicationsModule: ModuleSpec = {
  name: 'applications',
  summary: 'List, show, count, archive, and unarchive applications.',
  commands: [listCommand, showCommand, summaryCommand, archiveCommand, unarchiveCommand],
  helpFooter: [
    'Needs the applications:manage permission.',
    'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
  ],
};
