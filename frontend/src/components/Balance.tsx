'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppConfig } from '@/lib/api';
import { fetchUsdcBalance, useWallet } from '@/lib/wallet';

export function Balance({ config, required = 0 }: { config: AppConfig; required?: number }) {
  const { address, connect, busy, useTestWallet } = useWallet();
  const [amount, setAmount] = useState<number>();
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setAmount(undefined);
    setMessage('');
    if (!address || !config.horizonUrl || !config.usdc) return;
    fetchUsdcBalance(address, config.horizonUrl, config.usdc).then(balance => {
      if (!current) return;
      if (balance.usdc === null) setMessage('USDC trustline required');
      else setAmount(balance.usdc);
    }).catch(() => { if (current) setMessage('Balance unavailable'); });
    return () => { current = false; };
  }, [address, config, refresh, required]);
  return <div className="rounded-3xl bg-night p-6 text-white">
    <div className="flex justify-between text-sm"><span><FlowMark name="funding" /> Wallet balance</span>
      {address && <button aria-label="Refresh balance" onClick={() => setRefresh(n => n + 1)}><RefreshCw size={17} /></button>}</div>
    <p className="mt-2 text-2xl font-bold">{amount !== undefined ? amount.toFixed(2) + ' USDC' :
      message || (address ? 'Checking balance…' : 'Wallet disconnected')}</p>
    {config.localTestnet?.wallet && address !== config.localTestnet.wallet &&
      <button className="btn-primary btn-sm mt-4 mr-3" onClick={useTestWallet}>Use funded test wallet</button>}
    {address && config.localTestnet?.wallet === address && <p className="mt-2 text-lime-300">Local test wallet · Test USDC only</p>}
    {!address && <button className="mt-4 font-semibold text-lime-300 underline underline-offset-4" onClick={connect} disabled={busy}>Connect wallet</button>}
    {required > 0 && <p className="mt-3">Still needed · {required.toFixed(4)} USDC</p>}
    {amount !== undefined && required > amount && <p>Shortfall of {(required - amount).toFixed(4)} USDC</p>}
  </div>;
}
