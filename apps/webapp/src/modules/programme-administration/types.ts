export interface ProgrammeCandidate {
  id: string;
  fullName: string;
  birthYear: number;
  /** Selected batch years this row belongs to, ascending. Only requested years are returned. */
  batchYears: number[];
}
