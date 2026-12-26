'use client';

import { useCallback, useEffect, useState } from 'react';
import { authed } from '@/lib/api';

interface ClaimRow {
  batchLabel: string;
  organizationName: string;
  amountUsdc: string;
  claimed: boolean;
  claimedAt: string | null;
  txHash: string | null;
  expiresAt: string;
  expired: boolean;
  claimLink: string;
}

export function EmployeeDesk() {
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authed<{ claims: ClaimRow[] }>('/employee/claims');
      setClaims(res.claims);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-xl font-bold">My pay</h2>
          <p className="text-sm text-ink-mute">
            Only payroll rows addressed to your verified account email appear here. Claim links are private to you.
          </p>
        </div>
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
            <span>{error}</span>
            <button className="font-semibold underline underline-offset-4" onClick={() => void load()}>Retry</button>
          </div>
        )}
        {loading ? (
          <p aria-busy="true">Loading your payroll…</p>
        ) : claims.length === 0 ? (
          <p className="text-sm text-ink-mute">
            No payroll rows found for your email yet. Ask your employer to use this email as your employee reference, or open the claim link they sent you directly.
          </p>
        ) : (
          <ul className="space-y-3">
            {claims.map((claim) => (
              <li key={claim.claimLink} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
                <div>
                  <p className="text-lg font-semibold">{claim.amountUsdc} USDC</p>
                  <p className="text-sm text-ink-mute">{claim.organizationName} · {claim.batchLabel}</p>
                  <p className="text-[13px] text-ink-mute">
                    {claim.claimed
                      ? `Claimed ${claim.claimedAt ? new Date(claim.claimedAt).toLocaleDateString() : ''}`
                      : claim.expired
                        ? 'Expired'
                        : `Expires ${new Date(claim.expiresAt).toLocaleDateString()}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {claim.claimed ? (
                    claim.txHash && (
                      <span className="pill-tag font-mono text-[11px]">{claim.txHash.slice(0, 10)}…</span>
                    )
                  ) : claim.expired ? (
                    <span className="pill-tag">Expired</span>
                  ) : (
                    <a className="btn-primary btn-sm" href={claim.claimLink}>Open claim</a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
