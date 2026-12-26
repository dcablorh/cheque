'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { publicApi } from '@/lib/api';
import { Logo } from '@/components/ui';
import { WalletButton } from '@/components/WalletButton';
import { useWallet } from '@/lib/wallet';
import { signPayrollClaim, submitSignedClaim } from '@/lib/payroll-claim';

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
  const wallet = useWallet();
  const [claim, setClaim] = useState<ClaimDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [pendingHash, setPendingHash] = useState('');
  const [txHash, setTxHash] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [confirmed, setConfirmed] = useState<string>('');
  const [useSponsor, setUseSponsor] = useState(true);
  const [sponsorNote, setSponsorNote] = useState('');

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

  async function claimWithWallet() {
    if (!claim || !token || !wallet.address) return;
    setClaimError('');
    setSponsorNote('');
    setBusy(true);
    try {
      const signedXdr = await signPayrollClaim(
        {
          vaultContract: claim.vaultContract ?? '',
          batchIdHex: claim.batchIdHex,
          employeeRefHashHex: claim.employeeRefHashHex,
          amountStroops: claim.amountStroops,
          blindingHex: claim.blindingHex,
        },
        wallet.address,
        wallet.sign,
      );
      let hash: string;
      if (useSponsor) {
        try {
          const sponsored = await publicApi.post<{ txHash: string }>(
            `/payroll/claim/${encodeURIComponent(token)}/sponsor`,
            { signedXdr },
          );
          hash = sponsored.txHash;
        } catch {
          setSponsorNote('Sponsor unavailable, submitting directly with your wallet instead.');
          hash = await submitSignedClaim(signedXdr);
        }
      } else {
        hash = await submitSignedClaim(signedXdr);
      }
      setPendingHash(hash);
      try {
        await publicApi.post(`/payroll/claim/${encodeURIComponent(token)}/complete`, { txHash: hash });
        setConfirmed(hash);
        await load();
      } catch (e) {
        setConfirmError((e as Error).message);
      }
    } catch (e) {
      setClaimError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReceipt(hash = txHash) {
    if (!token) return;
    setConfirmError('');
    try {
      const res = await publicApi.post<{ claimedAt: string; txHash: string }>(
        `/payroll/claim/${encodeURIComponent(token)}/complete`,
        { txHash: hash },
      );
      setConfirmed(res.txHash);
      await load();
    } catch (e) {
      setConfirmError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <header className="mb-6 flex items-center justify-between gap-3">
        <Logo />
        <div className="flex items-center gap-2">
          <span className="pill-tag">Testnet</span>
          <WalletButton />
        </div>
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
              {!claim.vaultContract ? (
                <p role="alert" className="rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-sm">
                  This batch does not have a vault contract address yet. Ask your employer to finish funding setup.
                </p>
              ) : !wallet.address ? (
                <div className="space-y-3">
                  <p className="text-sm">Connect the Stellar wallet that should receive this salary.</p>
                  <button className="btn-primary w-full" disabled={wallet.busy} onClick={() => void wallet.connect()}>
                    {wallet.busy ? 'Connecting…' : 'Connect wallet'}
                  </button>
                  {wallet.error && <p role="alert" className="text-sm text-cedi">{wallet.error}</p>}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-ink-mute">
                    Paying to <span className="font-mono text-[12px]">{wallet.address}</span>. Public transfers reveal the claimed amount on-chain.
                  </p>
                  <label className="flex min-h-[44px] items-center gap-3 text-sm">
                    <input type="checkbox" checked={useSponsor} onChange={(e) => setUseSponsor(e.target.checked)} />
                    <span>Sponsor the testnet network fee (bounded relayer, falls back to direct submit)</span>
                  </label>
                  <button className="btn-primary w-full" disabled={busy} onClick={() => void claimWithWallet()}>
                    {busy ? 'Submitting claim…' : `Claim ${claim.amountUsdc} USDC`}
                  </button>
                  {sponsorNote && <p role="status" className="text-sm text-ink-mute">{sponsorNote}</p>}
                  {claimError && <p role="alert" className="break-all text-sm text-cedi">{claimError}</p>}
                </div>
              )}

              {pendingHash && !confirmed && (
                <div className="space-y-2 rounded-md border px-4 py-3 text-sm">
                  <p className="font-semibold">Transaction submitted</p>
                  <p className="break-all font-mono text-[12px]">{pendingHash}</p>
                  <p>Confirm on the receipt endpoint once the ledger finalizes. Do not retry the claim with the same link until you check this hash.</p>
                  {confirmError && <p role="alert" className="text-cedi">{confirmError}</p>}
                  <button className="btn-ghost btn-sm" onClick={() => void confirmReceipt(pendingHash)}>Record receipt</button>
                </div>
              )}

              <details className="rounded-xl border p-4 text-sm">
                <summary className="cursor-pointer font-semibold">Claim with another wallet or tool</summary>
                <div className="mt-3 space-y-2">
                  <p className="text-ink-mute">Call <code>claim</code> on the vault with these values, then paste the transaction hash.</p>
                  <div className="space-y-1 rounded-xl bg-green-900/5 p-3 font-mono text-[11px] break-all">
                    <p>batch: {claim.batchIdHex}</p>
                    <p>employee_ref_hash: {claim.employeeRefHashHex}</p>
                    <p>amount_stroops: {claim.amountStroops}</p>
                    <p>blinding: {claim.blindingHex}</p>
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
                  <button className="btn-ghost" disabled={txHash.length !== 64} onClick={() => void confirmReceipt()}>
                    Record claim
                  </button>
                </div>
              </details>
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
