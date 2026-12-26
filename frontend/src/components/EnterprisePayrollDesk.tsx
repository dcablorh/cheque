'use client';

import { useCallback, useEffect, useState } from 'react';
import { authed } from '@/lib/api';
import { generateAuditorKeyPair } from '@/lib/auditor';
import { fundPayroll, type PayrollFunding } from '@/lib/payroll-funding';
import { useWallet } from '@/lib/wallet';

interface OrgOption {
  id: string;
  name: string;
  role: string;
  permissions: string[];
}
interface Batch {
  id: string;
  batchIdHex: string;
  label: string;
  status: string;
  version: number;
  totalUsdc: string;
  rowCount: number;
  claimedCount: number;
  commitmentRoot: string;
  batchHash: string | null;
  expiresAt: string;
}
interface CreatedRow {
  rowIndex: number;
  claimLink: string;
  amountUsdc?: string;
}
interface Schedule {
  id: string;
  label: string;
  cadence: string;
  claimExpiryDays: number;
  nextRunAt: string;
  active: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved',
  ACTIVE: 'Funded · claimable',
  CLOSED: 'Closed',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

function defaultExpiry(): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EnterprisePayrollDesk() {
  const wallet = useWallet();
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [orgId, setOrgId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [label, setLabel] = useState('');
  const [tokenContract, setTokenContract] = useState('');
  const [vaultContract, setVaultContract] = useState('');
  const [auditorKey, setAuditorKey] = useState('');
  const [expiresAt, setExpiresAt] = useState(defaultExpiry());
  const [rowsText, setRowsText] = useState('');
  const [createdRows, setCreatedRows] = useState<CreatedRow[]>([]);
  const [txHash, setTxHash] = useState('');
  const [activeIntent, setActiveIntent] = useState<{ id: string; batchId: string; funding: PayrollFunding } | null>(null);
  const [fundingBusy, setFundingBusy] = useState(false);
  const [recon, setRecon] = useState<string>('');
  const [generatedPrivateKey, setGeneratedPrivateKey] = useState('');
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [cadence, setCadence] = useState('MONTHLY');

  const org = orgs.find((o) => o.id === orgId);
  const can = (permission: string) => org?.permissions.includes(permission) ?? false;

  const loadBatches = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const [res, scheduleRes] = await Promise.all([
        authed<{ batches: Batch[] }>(`/organizations/${id}/payroll/batches`),
        authed<{ schedules: Schedule[] }>(`/organizations/${id}/payroll/schedules`).catch(() => ({ schedules: [] })),
      ]);
      setBatches(res.batches);
      setSchedules(scheduleRes.schedules);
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
        if (first) await loadBatches(first);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadBatches]);

  async function onOrgChange(id: string) {
    setOrgId(id);
    setNotice('');
    setError('');
    await loadBatches(id);
  }

  async function generateAuditorKey() {
    setError('');
    try {
      const pair = await generateAuditorKeyPair();
      setAuditorKey(pair.publicKeyHex);
      setGeneratedPrivateKey(pair.privateKeyHex);
    } catch {
      setError('This browser cannot generate an X25519 view key. Use another browser or provide an existing public key.');
    }
  }

  async function createBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) return;
    setError('');
    setNotice('');
    setCreatedRows([]);
    try {
      const rows = rowsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, index) => {
          const [employeeRef, amount, employeeName] = line.split(',').map((v) => v?.trim() ?? '');
          if (!employeeRef || !amount) throw new Error(`Row ${index + 1}: use employeeRef, amount, optional name.`);
          return { employeeRef, amount, ...(employeeName ? { employeeName } : {}) };
        });
      if (rows.length === 0) throw new Error('Add at least one employee row.');
      const res = await authed<{ rows: CreatedRow[] }>(`/organizations/${orgId}/payroll/batches`, {
        method: 'POST',
        body: JSON.stringify({
          label,
          tokenContract,
          vaultContract: vaultContract || undefined,
          auditorPublicKey: auditorKey,
          expiresAt: new Date(expiresAt).toISOString(),
          rows,
        }),
      });
      setCreatedRows(res.rows);
      setNotice('Draft batch saved. Share each claim link privately with its employee — it is shown once here.');
      setLabel('');
      setRowsText('');
      await loadBatches(orgId);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function act(batchId: string, path: string, body: Record<string, unknown> = {}) {
    if (!orgId) return;
    setError('');
    setNotice('');
    try {
      return await authed<any>(`/organizations/${orgId}/payroll/batches/${batchId}/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    } catch (err) {
      setError((err as Error).message);
      return null;
    }
  }

  async function submit(batchId: string) {
    const res = await act(batchId, 'submit');
    if (res) { setNotice('Batch sent for approval.'); await loadBatches(orgId); }
  }
  async function decide(batchId: string, decision: 'APPROVED' | 'REJECTED') {
    const res = await act(batchId, 'approve', { decision });
    if (res) {
      setNotice(decision === 'REJECTED' ? 'Batch rejected and returned to draft.' : `Batch status: ${res.batch.status}.`);
      await loadBatches(orgId);
    }
  }
  async function createIntent(batchId: string) {
    const res = await act(batchId, 'funding-intents');
    if (res) {
      setActiveIntent({ id: res.fundingIntent.id, batchId, funding: res.funding });
      setTxHash(localStorage.getItem(`sencheq.funding.${orgId}.${batchId}`) ?? '');
      setNotice(`Review the funding details for ${res.fundingIntent.amountUsdc} USDC.`);
    }
  }
  async function confirmIntent(hash = txHash) {
    if (!activeIntent || !orgId) return;
    setError('');
    try {
      const res = await authed<any>(
        `/organizations/${orgId}/payroll/batches/${activeIntent.batchId}/funding-intents/${activeIntent.id}/confirm`,
        { method: 'POST', body: JSON.stringify({ txHash: hash }) },
      );
      setNotice(`Funding confirmed. Batch is ${res.batch.status}.`);
      localStorage.removeItem(`sencheq.funding.${orgId}.${activeIntent.batchId}`);
      setActiveIntent(null);
      setTxHash('');
      await loadBatches(orgId);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function submitFunding() {
    if (!activeIntent || !wallet.address) return;
    setError('');
    setFundingBusy(true);
    try {
      const hash = await fundPayroll(activeIntent.funding, wallet.address, wallet.sign, signedHash => {
        if (signedHash) localStorage.setItem(`sencheq.funding.${orgId}.${activeIntent.batchId}`, signedHash);
        else localStorage.removeItem(`sencheq.funding.${orgId}.${activeIntent.batchId}`);
        setTxHash(signedHash);
      });
      await confirmIntent(hash);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setFundingBusy(false);
    }
  }
  async function fetchClaimLinks(batchId: string) {
    if (!orgId) return;
    setError('');
    try {
      const res = await authed<{ links: { rowIndex: number; claimLink: string }[] }>(
        `/organizations/${orgId}/payroll/batches/${batchId}/claim-links`,
      );
      setCreatedRows(res.links);
      setNotice(`Loaded ${res.links.length} claim link(s). Share them privately with each employee.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function createSchedule() {
    if (!orgId) return;
    setError('');
    setNotice('');
    try {
      const rows = rowsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, index) => {
          const [employeeRef, amount, employeeName] = line.split(',').map((v) => v?.trim() ?? '');
          if (!employeeRef || !amount) throw new Error(`Row ${index + 1}: use employeeRef, amount, optional name.`);
          return { employeeRef, amount, ...(employeeName ? { employeeName } : {}) };
        });
      await authed(`/organizations/${orgId}/payroll/schedules`, {
        method: 'POST',
        body: JSON.stringify({
          label,
          cadence,
          tokenContract,
          vaultContract: vaultContract || undefined,
          auditorPublicKey: auditorKey,
          rows,
        }),
      });
      setNotice('Recurring schedule saved. Each period creates a draft that still needs approval and funding.');
      await loadBatches(orgId);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function toggleSchedule(scheduleId: string, active: boolean) {
    if (!orgId) return;
    setError('');
    try {
      await authed(`/organizations/${orgId}/payroll/schedules/${scheduleId}`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      });
      await loadBatches(orgId);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function syncLedger(batchId: string) {
    if (!orgId) return;
    setError('');
    setNotice('Checking Stellar RPC for new vault events…');
    try {
      const res = await authed<any>(`/organizations/${orgId}/payroll/batches/${batchId}/ledger-sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(
        `Ledger synced: ${res.ingested} new event(s), ${res.duplicates} duplicate(s), scanned ${res.scanned} contract event(s).`,
      );
      await loadBatches(orgId);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function showRecon(batchId: string) {
    if (!orgId) return;
    setError('');
    try {
      const res = await authed<any>(`/organizations/${orgId}/payroll/batches/${batchId}/reconciliation`);
      setRecon(JSON.stringify(res, null, 2));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function exportBundle(batchId: string) {
    if (!orgId) return;
    setError('');
    try {
      const res = await authed<any>(`/organizations/${orgId}/payroll/batches/${batchId}/export`);
      const blob = new Blob([JSON.stringify(res.manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sencheq-audit-${batchId}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Payroll batches</h2>
            <p className="text-sm text-ink-mute">
              Metadata-private testnet baseline: commitments and totals are public; public USDC transfers reveal claimed amounts.
            </p>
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
            {orgId && <button className="font-semibold underline underline-offset-4" onClick={() => void loadBatches(orgId)}>Retry</button>}
          </div>
        )}
        {loading ? <p>Loading batches…</p> : orgs.length === 0 ? (
          <p className="text-sm">Create an organization first in the Organization tab.</p>
        ) : can('batch.create') ? (
          <form onSubmit={createBatch} className="space-y-4 rounded-xl border border-dashed p-4">
            <h3 className="font-semibold">New batch</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <label>
                <span className="label">Batch label</span>
                <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="March payroll" required />
              </label>
              <label>
                <span className="label">Expiry</span>
                <input className="field" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
              </label>
              <label>
                <span className="label">USDC token contract</span>
                <input className="field" value={tokenContract} onChange={(e) => setTokenContract(e.target.value.trim())} placeholder="C…" required />
              </label>
              <label>
                <span className="label">Vault contract (optional)</span>
                <input className="field" value={vaultContract} onChange={(e) => setVaultContract(e.target.value.trim())} placeholder="C…" />
              </label>
              <label className="sm:col-span-2">
                <span className="label">Auditor view public key (64 hex)</span>
                <div className="flex flex-wrap gap-2">
                  <input className="field min-w-[240px] flex-1 font-mono text-sm" value={auditorKey} onChange={(e) => setAuditorKey(e.target.value.trim())} required minLength={64} maxLength={64} />
                  <button className="btn-ghost" type="button" onClick={() => void generateAuditorKey()}>Generate view key</button>
                </div>
              </label>
              {generatedPrivateKey && (
                <div className="space-y-2 rounded-xl border border-cedi/25 bg-danger-100 p-4 text-sm sm:col-span-2">
                  <p className="font-semibold">Save this auditor view private key offline now. It is shown once and never sent to the server.</p>
                  <code className="block select-all break-all rounded bg-white/70 p-2 font-mono text-[12px]">{generatedPrivateKey}</code>
                  <button className="btn-ghost btn-sm" type="button" onClick={() => navigator.clipboard?.writeText(generatedPrivateKey)}>Copy private key</button>
                </div>
              )}
            </div>
            <label className="block">
              <span className="label">Rows — one per line: employeeRef, amount (USDC), optional name</span>
              <textarea
                className="field font-mono text-sm"
                rows={5}
                value={rowsText}
                onChange={(e) => setRowsText(e.target.value)}
                placeholder={'ama@example.com, 4200.00, Ama Mensah\nkofi@example.com, 3100.50'}
                required
              />
            </label>
            <button className="btn-primary" type="submit">Save draft batch</button>
          </form>
        ) : (
          <p className="text-sm text-ink-mute">Your role ({org?.role}) can view batches but cannot create them.</p>
        )}

        {createdRows.length > 0 && (
          <div className="space-y-2 rounded-xl border p-4">
            <h3 className="font-semibold">Claim links (shown once)</h3>
            {createdRows.map((row) => (
              <div key={row.rowIndex} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">Row {row.rowIndex + 1} · {row.amountUsdc} USDC</span>
                <code className="break-all rounded bg-green-900/5 px-2 py-1 text-[12px]">{row.claimLink}</code>
                <button className="btn-ghost btn-sm" type="button" onClick={() => navigator.clipboard?.writeText(row.claimLink)}>Copy</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-xl font-bold">Batch history</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-ink-mute">No batches yet. Save a draft to start the approval flow.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-[13px] uppercase tracking-wide text-ink-mute">
                  <th className="py-2 pr-4">Batch</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Total</th>
                  <th className="py-2 pr-4">Rows</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id} className="border-b align-top last:border-0">
                    <td className="py-3 pr-4">
                      <p className="font-medium">{batch.label}</p>
                      <p className="text-[12px] text-ink-mute">v{batch.version} · expires {new Date(batch.expiresAt).toLocaleDateString()}</p>
                    </td>
                    <td className="py-3 pr-4">{STATUS_LABEL[batch.status] ?? batch.status}</td>
                    <td className="py-3 pr-4">{batch.totalUsdc} USDC</td>
                    <td className="py-3 pr-4">{batch.claimedCount}/{batch.rowCount}</td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        {batch.status === 'DRAFT' && can('batch.create') && (
                          <>
                            <button className="btn-ghost btn-sm" onClick={() => void submit(batch.id)}>Submit</button>
                          </>
                        )}
                        {can('batch.create') && ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'ACTIVE'].includes(batch.status) && (
                          <button className="btn-ghost btn-sm" onClick={() => void fetchClaimLinks(batch.id)}>Claim links</button>
                        )}
                        {batch.status === 'AWAITING_APPROVAL' && can('batch.approve') && (
                          <>
                            <button className="btn-primary btn-sm" onClick={() => void decide(batch.id, 'APPROVED')}>Approve</button>
                            <button className="btn-danger btn-sm" onClick={() => void decide(batch.id, 'REJECTED')}>Reject</button>
                          </>
                        )}
                        {batch.status === 'APPROVED' && can('batch.fund') && (
                          <button className="btn-primary btn-sm" onClick={() => void createIntent(batch.id)}>Prepare funding</button>
                        )}
                        {can('batch.read') && (
                          <button className="btn-ghost btn-sm" onClick={() => void showRecon(batch.id)}>Reconciliation</button>
                        )}
                        {batch.status === 'ACTIVE' && can('batch.fund') && (
                          <button className="btn-ghost btn-sm" onClick={() => void syncLedger(batch.id)}>Sync ledger</button>
                        )}
                        {can('audit.export') && (
                          <button className="btn-ghost btn-sm" onClick={() => void exportBundle(batch.id)}>Export audit bundle</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-xl font-bold">Recurring schedules</h2>
          <p className="text-sm text-ink-mute">Schedules only create draft batches per period. Approval and funding always stay manual.</p>
        </div>
        {can('batch.create') && (
          <div className="flex flex-wrap items-end gap-3">
            <label>
              <span className="label">Cadence for the current form</span>
              <select className="field" value={cadence} onChange={(e) => setCadence(e.target.value)}>
                <option value="MONTHLY">Monthly</option>
                <option value="BIWEEKLY">Biweekly</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </label>
            <button className="btn-ghost" type="button" onClick={() => void createSchedule()}>Save current form as schedule</button>
          </div>
        )}
        {schedules.length === 0 ? (
          <p className="text-sm text-ink-mute">No schedules yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-[13px] uppercase tracking-wide text-ink-mute">
                  <th className="py-2 pr-4">Schedule</th>
                  <th className="py-2 pr-4">Cadence</th>
                  <th className="py-2 pr-4">Next run</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((schedule) => (
                  <tr key={schedule.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 font-medium">{schedule.label}</td>
                    <td className="py-2 pr-4">{schedule.cadence}</td>
                    <td className="py-2 pr-4">{new Date(schedule.nextRunAt).toLocaleString()}</td>
                    <td className="py-2">
                      {can('batch.create') ? (
                        <button className="btn-ghost btn-sm" onClick={() => void toggleSchedule(schedule.id, !schedule.active)}>
                          {schedule.active ? 'Pause' : 'Resume'}
                        </button>
                      ) : schedule.active ? 'Active' : 'Paused'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {activeIntent && (
        <section className="card space-y-3 p-5 sm:p-6">
          <h2 className="text-xl font-bold">Confirm funding</h2>
          <p className="text-sm">Fund {batches.find(batch => batch.id === activeIntent.batchId)?.totalUsdc} USDC from your connected Stellar testnet wallet. Refunds return to this wallet after expiry.</p>
          <p className="break-all text-sm">Vault {activeIntent.funding.vaultContract}</p>
          {!wallet.address && <button className="btn-ghost" type="button" onClick={() => void wallet.connect()}>Connect wallet</button>}
          {wallet.address && <p className="break-all text-sm">Funding wallet {wallet.address}</p>}
          {wallet.error && <p role="alert">{wallet.error}</p>}
          <label className="block">
            <span className="label">Transaction hash</span>
            <input className="field font-mono text-sm" value={txHash} onChange={(e) => setTxHash(e.target.value.trim())} minLength={64} maxLength={64} />
          </label>
          <div className="flex gap-2">
            <button className="btn-primary" disabled={!wallet.address || fundingBusy || !!txHash} onClick={() => void submitFunding()}>{fundingBusy ? 'Waiting for wallet and network…' : 'Sign and fund payroll'}</button>
            <button className="btn-ghost" disabled={fundingBusy || txHash.length !== 64} onClick={() => void confirmIntent()}>Verify transaction</button>
            <button className="btn-ghost" disabled={fundingBusy} onClick={() => setActiveIntent(null)}>Close</button>
          </div>
        </section>
      )}

      {recon && (
        <section className="card space-y-3 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Reconciliation</h2>
            <button className="btn-ghost btn-sm" onClick={() => setRecon('')}>Close</button>
          </div>
          <pre className="overflow-auto rounded-xl bg-green-900/5 p-4 text-[12px]">{recon}</pre>
        </section>
      )}
    </div>
  );
}
