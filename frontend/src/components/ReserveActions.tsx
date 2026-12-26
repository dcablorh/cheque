'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { useState } from 'react';
import type { AppConfig } from '@/lib/api';
import { fetchUsdcBalance, useWallet } from '@/lib/wallet';

export function ReserveActions({ config, payout }: { config: AppConfig; payout?: number }) {
  const { address, sign, passkey, busy, error } = useWallet();
  const [amount, setAmount] = useState('');
  const [status, setStatus] = useState('');
  const [waiting, setWaiting] = useState(false);
  const { usdc, blendPool, horizonUrl } = config;
  if (config.network !== 'TESTNET' || !usdc || !horizonUrl) return null;
  if (payout && (!address || !blendPool)) return null;

  async function execute(action: 'setup' | 'supply' | 'withdraw' | 'cover') {
    if (!address || !usdc || !horizonUrl) return;
    setWaiting(true);
    setStatus('Preparing transaction…');
    try {
      const client = await import('@/lib/stellar-treasury');
      let hash: string;
      if (action === 'setup') {
        hash = await client.setupTestAccount(address, usdc, sign);
      } else {
        if (!blendPool) throw new Error('No pool configured.');
        let value = amount;
        if (action === 'cover' && payout) {
          const balance = await fetchUsdcBalance(address, horizonUrl, usdc);
          if (balance.usdc === null) throw new Error('USDC trustline required.');
          if (balance.usdc >= payout) return setStatus('Your wallet already covers this payment.');
          value = (Math.ceil((payout - balance.usdc) * 1e6) / 1e6).toFixed(6);
        }
        if (!window.confirm((action === 'supply' ? 'Supply ' : 'Withdraw ') + value + ' test USDC via Blend pool ' + blendPool + '?')) {
          return setStatus('Cancelled.');
        }
        hash = await client.moveReserve(blendPool, usdc, address, value, action !== 'supply', sign);
      }
      setStatus('Confirmed on testnet. Refresh your balance. ' + hash);
    } catch (e) { setStatus((e as Error).message); }
    finally { setWaiting(false); }
  }

  return <section className="space-y-3 rounded-3xl border bg-white p-5">
    {!address ? <>
      <h2 className="text-xl font-bold"><FlowMark name="passkey" /> Passkey wallet</h2>
      <p>Use a dedicated Stellar testnet account. Keep your passkey to retain access. Each signature requires device verification.</p>
      <button className="btn-primary" disabled={busy} onClick={() => passkey(true)}>Create passkey wallet</button>
      <button className="ml-3 underline" disabled={busy} onClick={() => passkey(false)}>Use existing passkey</button>
      {error && <p role="alert">{error}</p>}
    </> : payout ? <button className="underline" disabled={waiting} onClick={() => execute('cover')}>
      Withdraw the next payment’s shortfall from Blend
    </button> : <>
      <h2 className="text-xl font-bold"><FlowMark name="network" /> Stellar testnet</h2>
      <p className="break-all font-mono text-xs">{address}</p>
      <button disabled={waiting} className="underline" onClick={() => execute('setup')}>Activate account and enable USDC</button>
      <h3 className="font-bold"><FlowMark name="reserve" /> Blend reserve</h3>
      {blendPool ? <>
        <p className="break-all text-sm">Pool {blendPool}</p>
        <label className="block">Test USDC<input className="field" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <button disabled={waiting || !amount} className="btn-primary" onClick={() => execute('supply')}>Supply</button>
        <button disabled={waiting || !amount} className="ml-4 underline" onClick={() => execute('withdraw')}>Withdraw</button>
      </> : <p>Configure a Blend pool for this network to enable deposits and withdrawals.</p>}
    </>}
    {status && <p role="status" className="break-all text-sm">{status}</p>}
  </section>;
}
