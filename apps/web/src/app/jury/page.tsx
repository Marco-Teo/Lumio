import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { authentication } from '../../server/auth';
import { JuryArea } from './jury-area';
import './jury.css';

export default async function JuryPage() {
  if (!(await authentication().api.getSession({ headers: await headers() })))
    redirect('/login?returnTo=%2Fjury');
  return (
    <main className="platform jury-area">
      <JuryArea />
    </main>
  );
}
