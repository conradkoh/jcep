import { redirect } from 'next/navigation';

/** The candidates page retired; the contact directory is the one people browser. */
export default function ProgrammeCandidatesPage() {
  redirect('/app/contacts');
}
