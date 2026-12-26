'use client';

import { useEffect, useState } from 'react';
import { authed } from '@/lib/api';

type Job = { id: string; name: string; note: string; status: string; release_at?: string; expires_at: string };

export function AgentQueue({ token }: { token: string }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const refresh = () => authed<{ approvals: Job[] }>('/agents')
      .then(data => setJobs(data.approvals)).catch(e => setError(e.message));
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [token]);

  async function veto(id: string) {
    try {
      await authed('/agents/' + id + '/veto', { method: 'POST', body: '{}' });
      setJobs(list => list.filter(job => job.id !== id));
    } catch (e) { setError((e as Error).message); }
  }

  return <section className="space-y-3">
    {token && <div className="rounded-2xl bg-white p-5">
      <strong>One-use agent credential</strong>
      <p>Send this credential privately to the agent running the invoice check. It expires in 58 minutes. Keep this wallet idle until the payment clears.</p>
      <code className="block select-all break-all py-2">{token}</code>
    </div>}
    {jobs.map(job => <div className="rounded-2xl border bg-white p-4" key={job.id}>
      <strong>{job.name} · {job.note}</strong>
      <p>{job.status} · {job.release_at ? 'Release after ' + new Date(job.release_at).toLocaleTimeString() :
        'Expires at ' + new Date(job.expires_at).toLocaleTimeString()}</p>
      {job.status !== 'SUBMITTING' && <button className="underline" onClick={() => veto(job.id)}>Veto payment</button>}
    </div>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
