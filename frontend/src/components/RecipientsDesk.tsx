'use client';

import { useCallback, useEffect, useState } from 'react';
import { authed } from '@/lib/api';

interface OrgOption { id: string; name: string; role: string; permissions: string[] }
interface Recipient {
  id: string;
  name: string;
  externalId: string;
  destination: string;
  currency: string;
  defaultAmountUsdc: string | null;
}
interface ImportError { line: number; message: string }

const SAMPLE = `name,externalId,currency,amount,destination
Ama Mensah,emp-001,USD,4200.00,GAAZI4U6DN5R6XGX4X7ZQF5H2J6YQZ7T3YQY7R5M5JZ4Y2X5W3Y2Z4A2B
Kofi Boateng,emp-002,USD,3100.50,GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`;

export function RecipientsDesk() {
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [orgId, setOrgId] = useState('');
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [csv, setCsv] = useState(SAMPLE);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rowErrors, setRowErrors] = useState<ImportError[]>([]);

  const org = orgs.find((o) => o.id === orgId);
  const canImport = org?.permissions.includes('recipient.manage') ?? false;

  const loadRecipients = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await authed<{ recipients: Recipient[] }>(`/organizations/${id}/recipients`);
      setRecipients(res.recipients);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await authed<{ organizations: OrgOption[] }>('/organizations');
        setOrgs(res.organizations);
        const first = res.organizations[0]?.id ?? '';
        setOrgId(first);
        if (first) await loadRecipients(first);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadRecipients]);

  async function onOrgChange(id: string) {
    setOrgId(id);
    setError('');
    setNotice('');
    setRowErrors([]);
    await loadRecipients(id);
  }

  async function importCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) return;
    setError('');
    setNotice('');
    setRowErrors([]);
    setImporting(true);
    try {
      const res = await authed<{ imported: number; errors: ImportError[] }>(`/organizations/${orgId}/recipients/import`, {
        method: 'POST',
        body: JSON.stringify({ csv }),
      });
      setRowErrors(res.errors);
      setNotice(`Imported ${res.imported} recipient${res.imported === 1 ? '' : 's'}.${res.errors.length ? ` ${res.errors.length} row(s) need fixing.` : ''}`);
      await loadRecipients(orgId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Recipients</h2>
            <p className="text-sm text-ink-mute">Names and destinations are encrypted at rest. Every invalid CSV row is reported, never dropped silently.</p>
          </div>
          {orgs.length > 0 && (
            <label className="min-w-[220px]">
              <span className="label">Organization</span>
              <select className="field" value={orgId} onChange={(e) => void onOrgChange(e.target.value)}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.role}</option>)}
              </select>
            </label>
          )}
        </div>
        {notice && <p role="status" className="rounded-md border border-green-700/20 bg-lime-100 px-4 py-3 text-sm">{notice}</p>}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
            <span>{error}</span>
            {orgId && <button className="font-semibold underline underline-offset-4" onClick={() => void loadRecipients(orgId)}>Retry</button>}
          </div>
        )}
        {loading ? (
          <p aria-busy="true">Loading recipients…</p>
        ) : orgs.length === 0 ? (
          <p className="text-sm">Create an organization first in the Organization tab.</p>
        ) : canImport ? (
          <form onSubmit={importCsv} className="space-y-3 rounded-xl border border-dashed p-4">
            <h3 className="font-semibold">Import CSV</h3>
            <p className="text-sm text-ink-mute">Columns: name, externalId, currency, amount, destination. Up to 500 rows.</p>
            <label className="block">
              <span className="label">CSV content</span>
              <textarea className="field font-mono text-[12px]" rows={7} value={csv} onChange={(e) => setCsv(e.target.value)} required />
            </label>
            <button className="btn-primary" type="submit" disabled={importing}>{importing ? 'Importing…' : 'Import recipients'}</button>
            {rowErrors.length > 0 && (
              <ul className="space-y-1 rounded-md border border-cedi/25 bg-danger-100 p-3 text-sm text-[#7A150C]">
                {rowErrors.map((rowError, index) => (
                  <li key={`${rowError.line}-${index}`}>Line {rowError.line}: {rowError.message}</li>
                ))}
              </ul>
            )}
          </form>
        ) : (
          <p className="text-sm text-ink-mute">Your role ({org?.role}) can view recipients but cannot import them.</p>
        )}
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-xl font-bold">Directory</h2>
        {recipients.length === 0 ? (
          <p className="text-sm text-ink-mute">No recipients yet. Paste a CSV above to add your team.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-[13px] uppercase tracking-wide text-ink-mute">
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">External ID</th>
                  <th className="py-2 pr-4">Currency</th>
                  <th className="py-2 pr-4">Default amount</th>
                  <th className="py-2">Destination</th>
                </tr>
              </thead>
              <tbody>
                {recipients.map((recipient) => (
                  <tr key={recipient.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 font-medium">{recipient.name}</td>
                    <td className="py-2 pr-4 font-mono text-[12px]">{recipient.externalId}</td>
                    <td className="py-2 pr-4">{recipient.currency}</td>
                    <td className="py-2 pr-4">{recipient.defaultAmountUsdc ? `${recipient.defaultAmountUsdc} USDC` : '—'}</td>
                    <td className="max-w-[220px] truncate py-2 font-mono text-[12px]">{recipient.destination}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
