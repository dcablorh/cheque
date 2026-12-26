'use client';

import { FlowMark, type MarkName } from '@/components/art/FlowMark';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { authed, publicApi, session, type AppConfig } from '@/lib/api';
import { ReserveActions } from './ReserveActions';
import { Balance } from './Balance';
import { openReport } from '@/lib/audit';
import { WalletButton } from './WalletButton';
import { Payroll } from './Payroll';
import { Logo } from './ui';
import { OrganizationDesk } from './OrganizationDesk';
import dynamic from 'next/dynamic';
const EnterprisePayrollDesk = dynamic(() => import('./EnterprisePayrollDesk').then(m => m.EnterprisePayrollDesk), { ssr: false });
import { AuditorWorkspace } from './AuditorWorkspace';
import { RecipientsDesk } from './RecipientsDesk';
import { EmployeeDesk } from './EmployeeDesk';

const sections = { payroll: 'Payroll', batches: 'Batches', recipients: 'Recipients', treasury: 'Treasury', cheques: 'Cheques', audit: 'Audit', agents: 'Agents', organization: 'Organization', employee: 'My pay' }; const markFor: Record<string, MarkName> = { payroll: 'payroll', batches: 'report', recipients: 'recipients', treasury: 'treasury', cheques: 'cheques', audit: 'audit', agents: 'agents', organization: 'recipients', employee: 'privateRun' };
type Section = keyof typeof sections;

export function WorkspaceNav({ active, preview = false }: { active: Section; preview?: boolean }) {
  return <nav aria-label="Workspace" className="workspace-nav">
    {Object.entries(sections).map(([id, title]) => {
      return <Link key={id} href={id === 'cheques' ? '/app' : '/app/' + id + (preview ? '?preview=1' : '')}
        aria-current={active === id ? 'page' : undefined}
        className="workspace-link"><FlowMark name={markFor[id]} />{title}</Link>})}
  </nav>;
}

export function Workspace({ active }: { active: Exclude<Section, 'cheques'> }) {
  const [preview, setPreview] = useState(false);
  const [config, setConfig] = useState<AppConfig>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (active === 'audit') {
      setPreview(process.env.NODE_ENV === 'development' && new URLSearchParams(location.search).has('preview'));
      return;
    }
    if (process.env.NODE_ENV === 'development' && new URLSearchParams(location.search).has('preview')) {
      setPreview(true);
      publicApi.get<AppConfig>('/config')
        .then(data => setConfig({ ...data, chainEnabled: false, walletFunding: false }))
        .catch(e => setError(e.message));
      return;
    }
    if (!session.get()) {
      location.replace('/app?next=' + active);
      return;
    }
    authed('/me').then(() => publicApi.get<AppConfig>('/config')).then(setConfig)
      .catch(e => setError(e.message));
  }, [active]);
  return <main className="workspace mx-auto max-w-[1120px] px-4 py-6 sm:px-8">
    <header className="app-bar">
      <Link href="/" aria-label="sencheq home"><Logo /></Link>
      <div className="flex items-center gap-2">
        <span className="pill-tag hidden sm:inline-flex">Workspace</span>
        {config && <WalletButton />}
      </div>
    </header>
    <WorkspaceNav active={active} preview={preview} />
    <div className="workspace-title">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{sections[active]}</h1>
      <span className="text-sm font-medium text-ink-mute">{config?.network}</span>
    </div>
    {preview && (
      <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-[color:var(--hairline)] bg-lime-100 px-4 py-2 text-sm font-medium text-green-900">
        <span className="h-2 w-2 rounded-full bg-lime-500" aria-hidden />
        Local preview · Sample data, payments are disabled.
      </p>
    )}
    {error && (
      <div role="alert" className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-[15px] text-[#7A150C]">
        <span className="font-semibold">{error}</span>
        <Link href="/app" className="font-semibold underline underline-offset-4">
          Sign in again
        </Link>
      </div>
    )}
    {active === 'organization' ? <OrganizationDesk /> : active === 'batches' ? <EnterprisePayrollDesk /> : active === 'recipients' ? <RecipientsDesk /> : active === 'employee' ? <EmployeeDesk /> : active === 'audit' ? <Audit /> : config ?
      active === 'treasury' ? <Treasury config={config} /> :
      <Payroll config={config} preview={preview} agent={active === 'agents'} /> :
      !error && <p>Loading workspace…</p>}
  </main>;
}

function Treasury({ config }: { config: AppConfig }) {
  const [principal, setPrincipal] = useState('');
  const [apy, setApy] = useState('');
  const [days, setDays] = useState('30');
  const estimate = Number(principal) * Math.expm1(Math.log1p(Number(apy) / 100) * Number(days) / 365);
  return <div className="space-y-6">
    <Balance config={config} />
    <ReserveActions config={config} />
    <section className="space-y-4 rounded-3xl border bg-white p-6">
      <h2 className="text-xl font-bold">Plan your payroll reserve</h2>
      <p className="text-sm">Enter your expected annual yield to estimate earnings before payday. Actual returns vary.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <label>Reserve in USDC<input className="field" type="number" min="0" value={principal} onChange={e => setPrincipal(e.target.value)} /></label>
        <label>Annual yield (%)<input className="field" type="number" min="0" value={apy} onChange={e => setApy(e.target.value)} /></label>
        <label>Days to payday<input className="field" type="number" min="1" value={days} onChange={e => setDays(e.target.value)} /></label>
      </div>
      <p className="font-bold">Estimated earnings {Number.isFinite(estimate) && +days > 0 && +principal >= 0 && +apy >= 0 ? estimate.toFixed(4) : '—'} USDC</p>
    </section>
    <h2 className="text-xl font-bold">Exchange rates per USDC</h2>
    {config.corridors.map(c => <div key={c.code} className="flex flex-wrap justify-between gap-2 border-b pb-3">
      <span>{c.name}</span><span className="text-sm">{c.fxSource}</span><strong>{c.perUsdc} {c.currency}</strong>
    </div>)}
  </div>;
}

function Audit() {
  const [file, setFile] = useState<File>();
  const [key, setKey] = useState('');
  const [result, setResult] = useState('');
  async function unlock() {
    if (!file) return;
    try { setResult(await openReport(await file.text(), key)); }
    catch { setResult('Check the report file and viewing key.'); }
  }
  return <div className="space-y-6">
  <AuditorWorkspace />
  <section className="space-y-5 rounded-3xl border bg-white p-6">
    <h2 className="text-xl font-bold">Open a payroll report</h2>
    <p>Select the encrypted file and enter the key the sender shared with you. The report opens on this device.</p>
    <input type="file" aria-label="Encrypted report" className="max-w-full" onChange={e => { setResult(''); setFile(e.target.files?.[0]); }} />
    <label className="block">Viewing key<input type="password" className="field" value={key} onChange={e => { setResult(''); setKey(e.target.value); }} /></label>
    <button className="btn-primary" disabled={!file || !key} onClick={unlock}>Open report</button>
    {result && <pre className="overflow-auto whitespace-pre-wrap break-all rounded-xl bg-night/5 p-4">{result}</pre>}
  </section>
  </div>;
}
