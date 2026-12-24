'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { publicApi } from '@/lib/api';
import { Logo } from '@/components/ui';

interface ClaimDetails {
  batchIdHex: string;
  batchLabel: string;
  organizationName: string | null;
  tokenContract: string;
  vaultContract: string | null;
  commitmentHex: string;
  employeeRefHashHex: string;
  amountStroops: string;
  amountUsdc: string;
  blindingHex: string;
  claimed: boolean;
  claimedAt: string | null;
  claimTxHash: string | null;
  expiresAt: string;
}

export default function PayrollClaimPage() {
  const params = useParams<{ token: string }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const [claim, setClaim] = useState<ClaimDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [txHash, setTxHash] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [confirmed, setConfirmed] = useState<string>('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await publicApi.post<ClaimDetails>(`/payroll/claim/${encodeURIComponent(token)}`);
      setClaim(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  async function confirmReceipt() {
    if (!token) return;
    setConfirmError('');
    try {
      const res = await publicApi.post<{ claimedAt: string; txHash: string }>(
        `/payroll/claim/${encodeURIComponent(token)}/complete`,
        { txHash },
      );
      setConfirmed(res.txHash);
      await load();
    } catch (e) {
      setConfirmError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <header className="mb-6 flex items-center justify-between">
        <Logo />
        <span className="pill-tag">Testnet</span>
      </header>

      {loading ? (
        <section className="card p-6" aria-busy="true"><p>Opening your claim…</p></section>
      ) : error ? (
        <section className="card space-y-3 p-6" role="alert">
          <h1 className="text-2xl font-bold">Claim link unavailable</h1>
          <p>{error}</p>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={() => void load()}>Retry</button>
            <a className="btn-ghost" href="/">Go home</a>
          </div>
        </section>
      ) : claim ? (
        <section className="card space-y-5 p-6">
          <div>
            <p className="eyebrow text-ink-mute">Payroll claim</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">{claim.amountUsdc} USDC</h1>
            <p className="mt-1 text-sm text-ink-mute">
              {claim.organizationName ?? 'Employer'} · {claim.batchLabel}
            </p>
          </div>

          <dl className="grid gap-2 rounded-xl border p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-ink-mute">Network</dt><dd className="font-medium">Stellar Testnet</dd></div>
            <div><dt className="text-ink-mute">Expires</dt><dd className="font-medium">{new Date(claim.expiresAt).toLocaleString()}</dd></div>
            <div className="sm:col-span-2">
              <dt className="text-ink-mute">Token contract</dt>
              <dd className="break-all font-mono text-[12px]">{claim.tokenContract}</dd>
            </div>
          </dl>

          {claim.claimed ? (
            <div role="status" className="rounded-md border border-green-700/20 bg-lime-100 px-4 py-3 text-sm">
              <p className="font-semibold">This salary has been claimed.</p>
              {claim.claimTxHash && <p className="mt-1 break-all font-mono text-[12px]">tx {claim.claimTxHash}</p>}
            </div>
          ) : (
            <>
              <div className="space-y-2 text-sm">
                <p className="font-semibold">Claim with your Stellar wallet</p>
                <p className="text-ink-mute">
                  Call <code>claim</code> on the payroll vault with the values below, sending the payout to your wallet address.
                  Public transfers reveal the claimed amount on-chain.
                </p>
                <div className="space-y-1 rounded-xl bg-green-900/5 p-3 font-mono text-[11px] break-all">
                  <p>batch: {claim.batchIdHex}</p>
                  <p>employee_ref_hash: {claim.employeeRefHashHex}</p>
                  <p>amount_stroops: {claim.amountStroops}</p>
                  <p>blinding: {claim.blindingHex}</p>
                </div>
                <p className="text-ink-mute">After the transaction finishes, paste its hash to record your receipt.</p>
              </div>
              <label className="block">
                <span className="label">Transaction hash</span>
                <input
                  className="field font-mono text-sm"
                  value={txHash}
                  onChange={(e) => setTxHash(e.target.value.trim())}
                  minLength={64}
                  maxLength={64}
                  placeholder="64 hex characters"
                />
              </label>
              {confirmError && <p role="alert" className="text-sm text-cedi">{confirmError}</p>}
              {confirmed && <p role="status" className="text-sm">Receipt recorded for {confirmed.slice(0, 12)}…</p>}
              <button className="btn-primary w-full" disabled={txHash.length !== 64} onClick={() => void confirmReceipt()}>
                Record my claim
              </button>
            </>
          )}

          <p className="text-[12px] text-ink-mute">
            Never share this link. Whoever opens it can read the claim details.
          </p>
        </section>
      ) : null}
    </main>
  );
}
