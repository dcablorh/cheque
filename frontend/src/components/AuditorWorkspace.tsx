'use client';

import { useCallback, useEffect, useState } from 'react';
import { authed } from '@/lib/api';
import {
  auditRowsCsv,
  decryptAuditBundle,
  summariseDecrypted,
  type AuditBundle,
  type DecryptedAuditRow,
} from '@/lib/auditor';

interface OrgOption { id: string; name: string; role: string }
interface BatchOption { id: string; label: string; totalUsdc: string; rowCount: number; status: string }

function stroopsToUsdc(stroops: bigint): string {
  const whole = stroops / 10_000_000n;
  const frac = (stroops % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function AuditorWorkspace() {
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [orgId, setOrgId] = useState('');
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [batchId, setBatchId] = useState('');
  const [bundle, setBundle] = useState<AuditBundle | null>(null);
  const [viewKey, setViewKey] = useState('');
  const [rows, setRows] = useState<DecryptedAuditRow[] | null>(null);
  const [verified, setVerified] = useState(false);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [decrypting, setDecrypting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    authed<{ organizations: OrgOption[] }>('/organizations')
      .then((res) => {
        setOrgs(res.organizations);
        setOrgId(res.organizations[0]?.id ?? '');
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const loadBatches = useCallback(async (id: string) => {
    if (!id) return;
    setLoadingBatches(true);
    setBatches([]);
    setBatchId('');
    setBundle(null);
    setRows(null);
    try {
      const res = await authed<{ batches: BatchOption[] }>(`/organizations/${id}/payroll/batches`);
      setBatches(res.batches);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  useEffect(() => { if (orgId) void loadBatches(orgId); }, [orgId, loadBatches]);

  const loadBundle = useCallback(async (oId: string, bId: string) => {
    if (!oId || !bId) return;
    setLoadingBundle(true);
    setError('');
    setRows(null);
    try {
      const res = await authed<AuditBundle>(`/organizations/${oId}/payroll/batches/${bId}/export`);
      setBundle(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingBundle(false);
    }
  }, []);

  useEffect(() => { if (orgId && batchId) void loadBundle(orgId, batchId); }, [orgId, batchId, loadBundle]);

  async function decrypt() {
    if (!bundle) return;
    setError('');
    setDecrypting(true);
    try {
      const result = await decryptAuditBundle(viewKey.trim().toLowerCase(), bundle);
      setRows(result.rows);
      setVerified(result.verified);
    } catch {
      setError('Could not decrypt with this view key. Check the 64-character hex key and that it matches the auditor public key used for this batch.');
      setRows(null);
    } finally {
      setDecrypting(false);
    }
  }

  function exportCsv() {
    if (!rows || !bundle) return;
    const label = batches.find((b) => b.id === batchId)?.label ?? 'payroll';
    const csv = auditRowsCsv(label, rows);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `sencheq-audit-${bundle.manifest.batchIdHex.slice(0, 8)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const summary = rows ? summariseDecrypted(rows) : null;

  return (
    <section className="space-y-5 rounded-3xl border bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Auditor workspace</h2>
          <p className="text-sm text-ink-mute">Read-only. Decryption happens on this device; the view key is never sent to the server.</p>
        </div>
        <span className="pill-tag">Read-only</span>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
          <span>{error}</span>
          {orgId && <button className="font-semibold underline underline-offset-4" onClick={() => void loadBatches(orgId)}>Retry</button>}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className="label">Organization</span>
          <select className="field" value={orgId} onChange={(e) => setOrgId(e.target.value)} disabled={orgs.length === 0}>
            {orgs.length === 0 && <option value="">No organizations</option>}
            {orgs.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.role}</option>)}
          </select>
        </label>
        <label>
          <span className="label">Batch</span>
          <select className="field" value={batchId} onChange={(e) => setBatchId(e.target.value)} disabled={loadingBatches || batches.length === 0}>
            <option value="">{loadingBatches ? 'Loading batches…' : batches.length === 0 ? 'No batches' : 'Select a batch'}</option>
            {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.label} · {batch.totalUsdc} USDC · {batch.rowCount} rows</option>)}
          </select>
        </label>
      </div>

      {loadingBundle && <p aria-busy="true">Loading audit bundle…</p>}

      {bundle && (
        <>
          <label className="block">
            <span className="label">Auditor view private key (64 hex, stays in this browser)</span>
            <input
              className="field font-mono text-sm"
              type="password"
              autoComplete="off"
              value={viewKey}
              onChange={(e) => { setViewKey(e.target.value.trim()); setRows(null); }}
              minLength={64}
              maxLength={64}
              placeholder="64 hex characters"
            />
          </label>
          <button className="btn-primary" disabled={viewKey.length !== 64 || decrypting} onClick={() => void decrypt()}>
            {decrypting ? 'Decrypting…' : 'Verify and decrypt batch'}
          </button>
        </>
      )}

      {rows && summary && (
        <div className="space-y-4">
          <div
            role="status"
            className={`rounded-md border px-4 py-3 text-sm ${verified ? 'border-green-700/20 bg-lime-100' : 'border-cedi/25 bg-danger-100 text-[#7A150C]'}`}
          >
            <p className="font-semibold">
              {verified ? 'Verified — every row matches its on-chain commitment.' : 'Verification failed — tampered or mismatched records found.'}
            </p>
            <p className="mt-1">
              Total {stroopsToUsdc(summary.totalStroops)} USDC · claimed {stroopsToUsdc(summary.claimedStroops)} · unclaimed {stroopsToUsdc(summary.unclaimedStroops)} · {summary.claimedCount}/{rows.length} claimed
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-[13px] uppercase tracking-wide text-ink-mute">
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Claimed</th>
                  <th className="py-2">Check</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.rowIndex} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <p className="font-medium">{row.employeeName || row.employeeRef || '—'}</p>
                      <p className="text-[12px] text-ink-mute">{row.employeeRef}</p>
                    </td>
                    <td className="py-2 pr-4">{stroopsToUsdc(BigInt(row.amountStroops))} USDC</td>
                    <td className="py-2 pr-4">{row.claimed ? 'Yes' : 'No'}</td>
                    <td className="py-2">{row.verified ? 'OK' : row.problem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button className="btn-ghost" onClick={exportCsv}>Export tax-ready CSV</button>
        </div>
      )}
    </section>
  );
}
