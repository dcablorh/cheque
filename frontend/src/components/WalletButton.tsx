'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, LogOut, Wallet } from 'lucide-react';
import { shortAddress, useWallet } from '@/lib/wallet';
import { NetworkIcon, Spinner } from '@/components/ui';

/**
 * Connect button, or once linked a wallet chip that opens a small menu: the full address,
 * one-tap copy (with a "Copied" confirmation) and disconnect.
 */
export function WalletButton({ className = '', demoAddress }: { className?: string; /** preview only */ demoAddress?: string }) {
  const wallet = useWallet();
  const { busy, error, connect, disconnect } = wallet;
  const address = demoAddress ?? wallet.address;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<boolean | 'failed'>(false);
  const box = useRef<HTMLDivElement>(null);

  // close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function copy() {
    if (!address) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(address);
      ok = true;
    } catch {
      // older or locked-down browsers: copy through a hidden text field instead
      const t = document.createElement('textarea');
      t.value = address;
      t.setAttribute('readonly', '');
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      t.remove();
    }
    setCopied(ok ? true : 'failed');
    setTimeout(() => setCopied(false), 2000);
  }

  if (address) {
    return (
      <div ref={box} className={`relative ${className}`}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border-[1.5px] border-green-900/15 bg-white py-1 pl-1 pr-3 text-sm font-bold transition duration-150 hover:border-green-900/40"
        >
          <span className="relative">
            <NetworkIcon id="stellar" className="h-8 w-8" />
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-lime-500" aria-hidden />
          </span>
          <span className="font-mono text-xs tracking-wide">{shortAddress(address)}</span>
          <ChevronDown className={`h-4 w-4 transition duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>

        {open && (
          <div role="menu" className="absolute right-0 top-[calc(100%+8px)] z-50 w-[290px] animate-rise rounded-lg border border-green-900/10 bg-white p-3 shadow-toast">
            <div className="flex items-center gap-3 rounded-md bg-cream-100 p-3">
              <NetworkIcon id="stellar" className="h-9 w-9 shrink-0" />
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  Wallet connected <span className="h-2 w-2 rounded-full bg-lime-500" aria-hidden />
                </p>
                <p className="mt-0.5 select-all break-all font-mono text-[11px] leading-snug text-ink-mute">{address}</p>
              </div>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={copy}
              className="mt-2 flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-bold hover:bg-green-900/5"
            >
              {copied === true ? <Check className="h-4 w-4 text-brand-700" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              <span aria-live="polite">{copied === true ? 'Copied' : copied === 'failed' ? 'Select the address above to copy' : 'Copy address'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                disconnect();
              }}
              className="flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-bold text-cedi hover:bg-danger-100"
            >
              <LogOut className="h-4 w-4" aria-hidden /> Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button type="button" onClick={connect} disabled={busy} className={`btn-ghost !h-11 !px-4 !text-sm ${className}`}>
        {busy ? <Spinner /> : <Wallet className="h-4 w-4" aria-hidden />}
        <span className="sm:hidden">Wallet</span>
        <span className="hidden sm:inline">Connect wallet</span>
      </button>
      {error && <span className="max-w-[220px] text-right text-[11px] font-bold text-cedi">{error}</span>}
    </div>
  );
}
