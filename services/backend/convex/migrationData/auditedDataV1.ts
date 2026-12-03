/**
 * The immutable bootstrap input for the audited reference data.
 *
 * This snapshot is frozen: runtime code must never import it. Only the schema type and the
 * bootstrap migrations read it, and every value here is copied verbatim from the audited source.
 * No timestamps, `_id`s or revisions belong in this file.
 */

export const REFERENCE_SEED_KEY = 'audited-data-v1' as const;

export const SEED_GROUPS = ['candidates'] as const;
export type SeedGroup = (typeof SEED_GROUPS)[number];

export interface SeedCandidate {
  candidateId: string;
  fullName: string;
  birthYear: number;
}

export const candidateSeedRows: readonly SeedCandidate[] = [
  // Born 2008 … Born 2005 — copied verbatim from HARDCODED_CANDIDATES at e9d167d.
  { candidateId: 'cand-032', fullName: 'Joyce Tan', birthYear: 2008 },
  { candidateId: 'cand-033', fullName: 'Evangelynn Lim', birthYear: 2008 },
  { candidateId: 'cand-034', fullName: "Ch'i Hui Tan", birthYear: 2008 },
  { candidateId: 'cand-035', fullName: 'Lavie Tan', birthYear: 2008 },
  { candidateId: 'cand-036', fullName: 'Sean Quek', birthYear: 2008 },
  { candidateId: 'cand-037', fullName: 'Jonathan Ho', birthYear: 2008 },
  { candidateId: 'cand-038', fullName: 'Anne Tay', birthYear: 2008 },
  { candidateId: 'cand-039', fullName: 'Shi En', birthYear: 2008 },
  { candidateId: 'cand-026', fullName: 'Elisabelle Lim', birthYear: 2007 },
  { candidateId: 'cand-027', fullName: 'Eugenia Heng', birthYear: 2007 },
  { candidateId: 'cand-028', fullName: 'Hannah Cheong', birthYear: 2007 },
  { candidateId: 'cand-029', fullName: 'Jareb Seow', birthYear: 2007 },
  { candidateId: 'cand-030', fullName: 'Jeremiah Chua', birthYear: 2007 },
  { candidateId: 'cand-031', fullName: 'Nicholas Dubs', birthYear: 2007 },
  { candidateId: 'cand-021', fullName: 'Emma Tiah', birthYear: 2006 },
  { candidateId: 'cand-022', fullName: 'Joash Cheong', birthYear: 2006 },
  { candidateId: 'cand-023', fullName: 'Katie Tan', birthYear: 2006 },
  { candidateId: 'cand-024', fullName: 'Racheal Tan', birthYear: 2006 },
  { candidateId: 'cand-025', fullName: 'Tan Chih-Yu', birthYear: 2006 },
  { candidateId: 'cand-008', fullName: 'Grace Chan', birthYear: 2005 },
  { candidateId: 'cand-009', fullName: 'Jacqueline Gabrielle', birthYear: 2005 },
  { candidateId: 'cand-010', fullName: 'Jonadab Tan', birthYear: 2005 },
  { candidateId: 'cand-011', fullName: 'Lim Han', birthYear: 2005 },
  { candidateId: 'cand-012', fullName: 'Ranen Seow', birthYear: 2005 },
  { candidateId: 'cand-013', fullName: 'Tan Tian Sheng', birthYear: 2005 },
  { candidateId: 'cand-014', fullName: 'Brandon Lee', birthYear: 2005 },
  { candidateId: 'cand-015', fullName: 'Chester Seah', birthYear: 2005 },
  { candidateId: 'cand-016', fullName: 'Emmanuel Koh', birthYear: 2005 },
  { candidateId: 'cand-017', fullName: 'Jonathan Lim', birthYear: 2005 },
  { candidateId: 'cand-018', fullName: 'Joshel Lim', birthYear: 2005 },
  { candidateId: 'cand-019', fullName: 'Meryl Lyn Pang', birthYear: 2005 },
  { candidateId: 'cand-020', fullName: 'Raeanne Cheong', birthYear: 2005 },
];

/** The active count per birth year the seed rows must reproduce: 13 / 5 / 6 / 8. */
export const candidateSeedCountsByBirthYear: ReadonlyMap<number, number> = new Map([
  [2005, 13],
  [2006, 5],
  [2007, 6],
  [2008, 8],
]);

export function isSeedGroup(value: string): value is SeedGroup {
  return (SEED_GROUPS as readonly string[]).includes(value);
}
