'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { TestInbox } from '@/components/TestInbox';

import { useState, useEffect } from 'react';
import { authed, fmtMoney, type AppConfig } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { sealReport } from '@/lib/audit';
import { runWalletTx, saveLink } from '@/lib/funding';
import { loadDraft, saveDraft } from '@/lib/payroll-draft';
import { ReserveActions } from './ReserveActions';
import { AgentQueue } from './AgentQueue';
import { PrivateRun } from './PrivateRun';
import { Balance } from './Balance';

type Run = {
  id: string;
  currency: string;
  started: string;
  recipients: number;
  total: string;
  pending: number;
  claimed: number;
  memo?: string;
};

type Payment = {
  name: string;
  email: string;
  amount: number;
  id?: string;
  claimUrl?: string;
  txHash?: string;
  uncertain?: boolean;
};

export function Payroll({ config, agent, preview }: { config: AppConfig; agent: boolean; preview: boolean }) {
  const { address, sign } = useWallet();
  const [code, setCode] = useState(((preview || config.localTestnet) && config.corridors.find(c => c.code === 'US')?.code) || config.corridors[0]?.code);
  const [payrollId, setPayrollId] = useState('');
  const [runs, setRuns] = useState<Run[]>([]);
  useEffect(() => {
    if (preview) return;
    authed<{ runs: Run[] }>('/payroll').then(r => setRuns(r.runs))
      .catch(() => setError('Could not load previous runs.'));
  }, [preview]);
  const [memo, setMemo] = useState('');
  const [raw, setRaw] = useState(preview && !agent
    ? 'Ama Owusu,ama@example.com,1240.00\nTunde Adeyemi,tunde@example.com,980.00\nMaya Santos,maya@example.com,1150.00\nNia Kamau,nia@example.com,820.00'
    : '');
  const [invoice, setInvoice] = useState<File>();
  const [token, setToken] = useState('');
  const [limit, setLimit] = useState('');
  const [rows, setRows] = useState<Payment[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState('');
  const [key, setKey] = useState('');
  const [details, setDetails] = useState(false);
  const corridor = config.corridors.find(c => c.code === code);
  if (!corridor) return <p>No exchange rates available. Refresh to try again.</p>;
  const { currency, perUsdc, minAmount, minAmountUsdc, maxAmount } = corridor;
  const total = rows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;
  const cost = (row: Payment) => row.amount / +perUsdc;
  const fee = (row: Payment) => {
    const rawFee = cost(row) * config.feeBps / 10_000;
    return config.feeMaxUsdc ? Math.min(rawFee, config.feeMaxUsdc) : rawFee;
  };
  const fees = rows.reduce((sum, row) => sum + fee(row), 0);
  const remaining = rows.filter(row => !row.txHash);
  const started = rows.some(row => row.id || row.uncertain);
  const pending = remaining[0];

  async function draftAction(save: boolean) {
    setBusy(true);
    try {
      if (save) {
        await saveDraft({ raw, memo, code });
        setError('Encrypted template saved in this browser.');
      } else {
        const draft = await loadDraft();
        const selected = config.corridors.find(c => c.code === draft.code);
        if (!selected) throw new Error('The saved currency is currently unavailable.');
        setCode(selected.code);
        setRaw(draft.raw);
        setMemo(draft.memo);
        setError('Template loaded for a new pay run. Check previous runs before approving.');
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function review() {
    setError('');
    try {
      const seen = new Set<string>();
      const lines = raw.trim().split(/\r?\n/);
      if (/^name[,\t]email[,\t]amount$/i.test(lines[0])) lines.shift();
      if (agent && (lines.length !== 1 || !invoice?.size)) throw new Error('Select one invoice and one recipient.');
      if (!lines.length || lines.length > 250) throw new Error('Enter 1 to 250 recipients.');
      const payments = lines.map((line, index) => {
        const fields = line.split(/[,\t]/).map(value => value.trim());
        const [name, contact, value] = fields;
        const email = contact?.toLowerCase();
        const amount = Number(value);
        if (fields.length !== 3 || name.length < 2 || name.length > 100 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d+(\.\d{1,2})?$/.test(value)) {
          throw new Error('Check name, email and amount on row ' + (index + 1));
        }
        if (seen.has(email)) throw new Error('Duplicate email on row ' + (index + 1));
        if (amount < Math.max(minAmount, Number(minAmountUsdc) || 0) || amount > maxAmount) {
          throw new Error('Amount outside the permitted range on row ' + (index + 1));
        }
        seen.add(email);
        return { name, email, amount };
      });
      if (agent && (!(+limit > 0) || payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) > Math.round(+limit * 100))) {
        throw new Error('Enter a positive spending cap covering the proposal.');
      }
      setPayrollId(crypto.randomUUID());
      setRows(payments);
    } catch (e) { setError((e as Error).message); }
  }

  async function approve(row: Payment) {
    if (!address || busy || row.uncertain || row.txHash || (owner && owner !== address)) return;
    if (address === config.localTestnet?.wallet &&
        !window.confirm('Approve ' + fmtMoney(row.amount, currency) + ' for ' + row.email +
          ' using about ' + (cost(row) + fee(row)).toFixed(4) + ' test USDC including fees?')) return;
    setOwner(address);
    setBusy(true);
    setError('');
    setKey('');
    function update(change: Partial<Payment>) {
      setRows(current => current.map(item => item.email === row.email ? { ...item, ...change } : item));
    }
    let id = row.id;
    try {
      if (!id) {
        const cheque = await authed<{ id: string; claimUrl: string }>('/cheques', {
          method: 'POST',
          body: JSON.stringify({ payrollId, payeeName: row.name, payeeEmail: row.email, amount: row.amount,
            corridor: code, note: memo.trim() || undefined, funderAddress: address, expiryHours: 168 }),
        });
        id = cheque.id;
        saveLink(id, cheque.claimUrl);
        update({ id, claimUrl: cheque.claimUrl });
      }
      if (agent && invoice) {
        const hash = await crypto.subtle.digest('SHA-256', await invoice.arrayBuffer());
        const invoiceHash = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
        const prepared = await authed<{ xdr: string; networkPassphrase: string }>('/cheques/' + id + '/tx/prepare', {
          method: 'POST', body: JSON.stringify({ op: 'create', invoiceHash }),
        });
        const signedXdr = await sign(prepared.xdr, prepared.networkPassphrase);
        const approval = await authed<{token: string}>('/agents/' + id + '/approve', {
          method: 'POST', body: JSON.stringify({ signedXdr }),
        });
        setToken(approval.token);
        return;
      }
      const result = await runWalletTx(id, 'create', sign);
      update({ txHash: result.txHash });
    } catch (e) {
      if (!id) update({ uncertain: true });
      setError((e as Error).message + (id ? ' Check the cheque status before retrying.' : ' Check Cheques before starting another run.'));
    } finally { setBusy(false); }
  }

  async function download() {
    try {
      const report = await sealReport({
        generatedAt: new Date().toISOString(), currency, total, recipients: rows.length,
        submitted: rows.length - remaining.length,
        submittedTotal: rows.reduce((sum, r) => sum + (r.txHash ? Math.round(r.amount * 100) : 0), 0) / 100,
        ...(details && { memo, payments: rows.map(({ name, email, amount, id, txHash }) => ({ name, email, amount, id, txHash })) }),
      });
      setKey(report.viewingKey);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([report.file], { type: 'application/json' }));
      link.download = 'sencheq-payroll.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch { setError('Unable to encrypt the report on this device.'); }
  }

  return <div className="run-layout">
    <aside aria-label="Funding and tools" className="run-sidebar">
    <Balance config={config} required={remaining.reduce((sum, r) => sum + cost(r) + fee(r), 0)} />
    {!agent && !rows.length && config.network === 'TESTNET' && <PrivateRun />}
    {config.localTestnet && !preview && <TestInbox />}
    {agent && !preview && <AgentQueue token={token} />}
    {rows.length > 0 && pending && <ReserveActions config={config} payout={cost(pending) + fee(pending)} />}
    </aside>
    <div className="min-w-0 space-y-5">
    {!rows.length ? <section className="space-y-5 rounded-3xl border bg-white p-5 sm:p-7">
      <h2 className="text-xl font-bold">{agent ? 'Review an agent proposal' : 'New pay run'}</h2>
      {agent && <p>Authorize one testnet payment. Your agent must present the matching invoice digest within 42 minutes. You have 15 minutes to veto after the trigger. The cap excludes fees.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label>{agent ? 'Invoice or milestone reference' : 'Memo for recipients'}
          <input className="field" maxLength={80} placeholder={agent ? 'Invoice number' : 'December payroll'} value={memo} onChange={e => setMemo(e.target.value)} /></label>
        <label>Pay currency<select className="field" value={code} onChange={e => setCode(e.target.value as typeof code)}>
          {config.corridors.map(c => <option key={c.code} value={c.code}>{c.currency} · {c.name}</option>)}
        </select></label>
        {agent && <label>Invoice or milestone file<input className="block w-full" type="file" onChange={e => setInvoice(e.target.files?.[0])} /></label>}
        {agent && <label>Proposal cap ({currency})<input type="number" min="0" step="0.01" className="field" value={limit} onChange={e => setLimit(e.target.value)} /></label>}
      </div>
      {!agent && config.localTestnet && !raw && <button type="button" className="text-sm font-semibold underline"
        onClick={() => { setCode('US'); setRaw('Ama Owusu,ama@example.com,1.50\nNia Kamau,nia@example.com,1.75'); }}>
        Load two test payments ($3.25 before fees)
      </button>}
      <label className="block">Recipients
        <span className="my-2 block text-sm">Paste rows or import a CSV. Each row needs a name, email and amount in {currency}.</span>
        <textarea className="field min-h-36 font-mono text-sm" value={raw} placeholder="Ama Owusu,ama@example.com,250.00" onChange={e => setRaw(e.target.value)} />
      </label>
      <input className="max-w-full text-sm" type="file" aria-label="Import CSV" accept=".csv,.tsv" onChange={async e => {
        const file = e.target.files?.[0];
        if (file) try { setRaw(await file.text()); } catch { setError('Could not read the file.'); }
      }} />
      {!agent && <div className="space-y-2 text-sm">
        <p>Your passkey protects one template in this browser. Saving replaces it.</p>
        <button className="mr-4 min-h-11 underline" disabled={busy || !raw.trim()} onClick={() => draftAction(true)}>Save with passkey</button>
        <button className="min-h-11 underline" disabled={busy || !!raw} onClick={() => draftAction(false)}>Load template</button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-sm text-ink-mute">{raw.trim() ? raw.trim().split(/\r?\n/).length : 0} rows · {currency}</span><button className="btn-primary" disabled={busy || !raw.trim() || (agent && !memo.trim())} onClick={review}>Review payments</button></div>
    </section> : <>
      <section className="space-y-4 rounded-3xl border bg-white p-5">
        <div className="flex flex-wrap justify-between gap-3">
          <div><p>{rows.length} recipients</p><strong className="text-2xl">{fmtMoney(total, currency)}</strong></div>
          <div>Estimated funding<br /><strong>{(total / +perUsdc + fees).toFixed(4)} USDC</strong>
            <p className="text-sm">Includes {fees.toFixed(4)} USDC in fees</p></div>
        </div>
        <p className="text-sm">Each cheque expires in 7 days. Funding amounts are visible on Stellar. Review the final amount in your wallet. Leaving this page clears the run. Created cheques appear in Cheques.</p>
        <progress className="w-full accent-green-700" value={rows.length - remaining.length} max={rows.length} />
        {rows.map(row => <div key={row.email} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="min-w-0 break-all"><strong>{row.name}</strong><p className="text-sm">{row.email}</p></div>
          <span>{fmtMoney(row.amount, currency)}</span>
          {row.txHash && row.claimUrl && <a className="font-semibold underline" href={row.claimUrl} target="_blank" rel="noreferrer">Open claim</a>}
          {row.txHash ? <button className="underline" onClick={() => navigator.clipboard.writeText(row.claimUrl!).then(() => setError('Claim link copied.')).catch(() => setError('Clipboard unavailable. Open Cheques to share.'))}>Copy claim link</button> :
            <span>{row.uncertain ? 'Check Cheques' : token ? 'Delegated' : row.id ? 'Created' : 'Pending'}</span>}
        </div>)}
        {!started && !busy && <button className="mr-4 underline" onClick={() => { setRows([]); setKey(''); setError(''); }}>Edit run</button>}
        {pending && !token && <button className="btn-primary" disabled={busy || (agent && config.network !== 'TESTNET') || pending.uncertain || !address || !config.chainEnabled || !config.walletFunding || !!owner && address !== owner}
          onClick={() => approve(pending)}>{busy ? 'Awaiting approval…' : (agent ? 'Authorize agent for ' : pending.id ? 'Retry funding for ' : 'Approve ') + pending.name}</button>}
        {!pending && <p>All payments submitted.</p>}
        {owner && address !== owner && <p>Reconnect the original wallet.</p>}
        {!config.walletFunding && <p>Wallet funding is unavailable on this network.</p>}
      </section>
      <section className="space-y-4 rounded-3xl border bg-white p-5">
        <h2 className="text-xl font-bold"><FlowMark name="report" /> Encrypted report</h2>
        <label className="block"><input type="checkbox" checked={details} onChange={e => { setDetails(e.target.checked); setKey(''); }} /> Include names, emails, amounts and transaction references</label>
        <button className="btn-primary" disabled={busy} onClick={download}>Download {details ? 'details' : 'totals'}</button>
        {key && <p>Save this viewing key before leaving. Share it separately with the auditor to open the file in Audit.<code className="block select-all break-all p-3">{key}</code></p>}
      </section>
    </>}
    {!rows.length && runs.length > 0 && <section className="space-y-3">
      <h2 className="text-xl font-bold"><FlowMark name="history" /> Recent runs</h2>
      {runs.map(run => <div key={run.id + run.currency} className="flex flex-wrap justify-between gap-2 rounded-2xl border bg-white p-4">
        <div><strong>{run.memo || 'Payroll'}</strong><p>{new Date(run.started).toLocaleDateString()}</p></div>
        <div>{run.recipients} cheques · {run.pending} awaiting funding · {run.claimed} claimed</div>
        <strong>{fmtMoney(Number(run.total) / 100, run.currency)}</strong>
      </div>)}
    </section>}
    {error && <p role="status" className="rounded-xl bg-white p-4">{error}</p>}
    </div>
  </div>;
}
