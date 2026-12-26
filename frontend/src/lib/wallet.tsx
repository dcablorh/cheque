'use client';

import { authed, publicApi, type AppConfig } from './api';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import {
  isMobileBrowser,
  planWalletModules,
  PUBLIC_PASSPHRASE,
  readWalletConnectProjectId,
  walletConnectChain,
  type NavigatorLike,
  type WalletModuleLike,
} from './wallet-platform';

const KEY = 'cheque.wallet.v1';

interface WalletCtx {
  address: string | null;
  busy: boolean;
  error: string;
  connect: () => Promise<void>;
  useTestWallet: () => Promise<void>;
  passkey: (create: boolean) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Asks the wallet to sign a transaction XDR; resolves with the signed XDR. */
  sign: (xdr: string, networkPassphrase: string) => Promise<string>;
}

const Ctx = createContext<WalletCtx | null>(null);

let kitReady: Promise<typeof import('@creit.tech/stellar-wallets-kit/sdk')['StellarWalletsKit']> | null = null;

const WC_PROJECT_ID = readWalletConnectProjectId(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID);

/** WalletConnect (Reown) bridge: how phone wallet apps (LOBSTR, Freighter, xBull…) connect. Client-only. */
async function loadWalletConnect(networkPassphrase: string): Promise<WalletModuleLike | null> {
  if (!WC_PROJECT_ID) return null;
  try {
    const { WalletConnectModule, WalletConnectTargetChain } = await import('@creit.tech/stellar-wallets-kit/modules/wallet-connect');
    const chain = walletConnectChain(networkPassphrase) === 'stellar:pubnet' ? WalletConnectTargetChain.PUBLIC : WalletConnectTargetChain.TESTNET;
    const origin = window.location.origin;
    return new WalletConnectModule({
      projectId: WC_PROJECT_ID,
      allowedChains: [chain],
      metadata: {
        name: 'Sencheq',
        description: 'Send cheques by link.',
        url: origin,
        icons: [`${origin}/brand/sencheq-app-icon.png`],
      },
    }) as unknown as WalletModuleLike;
  } catch (e) {
    console.error('WalletConnect failed to load', e);
    return null;
  }
}

/** Loads the wallet kit on first use only: it touches `window`, so it can never run on the server. */
function loadKit(networkPassphrase: string) {
  if (!kitReady) {
    kitReady = (async () => {
      const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
        import('@creit.tech/stellar-wallets-kit/sdk'),
        import('@creit.tech/stellar-wallets-kit/modules/utils'),
        import('@creit.tech/stellar-wallets-kit/types'),
      ]);
      const isMainnet = networkPassphrase === PUBLIC_PASSPHRASE;
      const mobile = isMobileBrowser(navigator as NavigatorLike);
      const modules = planWalletModules({
        mobile,
        defaults: (defaultModules() as unknown as WalletModuleLike[]).map(module => {
          if (module.productName === 'Freighter') {
            Object.defineProperty(module, 'productName', { value: 'Varial (Freighter)', configurable: true });
          }
          return module;
        }),
        walletConnect: await loadWalletConnect(networkPassphrase),
      });
      StellarWalletsKit.init({
        modules: modules as unknown as Parameters<typeof StellarWalletsKit.init>[0]['modules'],
        network: isMainnet ? Networks.PUBLIC : Networks.TESTNET,
        // On phones nothing is "installed" as an extension; never send users to a download page.
        ...(mobile ? { authModal: { showInstallLabel: false } } : {}),
      });
      return StellarWalletsKit;
    })();
  }
  return kitReady;
}

export function WalletProvider({ children, networkPassphrase }: { children: React.ReactNode; networkPassphrase?: string }) {
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const np = networkPassphrase ?? 'Test SDF Network ; September 2015';

  useEffect(() => {
    try {
      setAddress(localStorage.getItem(KEY));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const remember = (a: string | null) => {
    setAddress(a);
    try {
      if (a) localStorage.setItem(KEY, a);
      else localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  };

  const connect = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const kit = await loadKit(np);
      const { address: a } = await kit.authModal();
      remember(a);
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? '';
      // Closing the picker is not an error worth showing.
      if (!/closed|cancel|reject|denied/i.test(msg)) setError(msg || 'Could not connect the wallet.');
    } finally {
      setBusy(false);
    }
  }, [np]);

  const useTestWallet = useCallback(async () => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
    try {
      const { localTestnet } = await publicApi.get<AppConfig>('/config');
      if (!localTestnet?.wallet) throw new Error('Test wallet is unavailable.');
      sessionStorage.setItem('sencheq.local-wallet', localTestnet.wallet);
      remember(localTestnet.wallet);
    } catch (e) { setError((e as Error).message); }
  }, []);

  const passkey = useCallback(async (create: boolean) => {
    setBusy(true);
    setError('');
    try {
      const client = await import('./stellar-treasury');
      remember(await client.connectPasskey(create));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }, []);

  const disconnect = useCallback(async () => {
    try {
      await (await loadKit(np)).disconnect();
    } catch {
      /* ignore */
    }
    sessionStorage.removeItem('sencheq.local-wallet');
    remember(null);
  }, [np]);

  const sign = useCallback(
    async (xdr: string, networkPassphrase: string) => {
      if (!address) throw new Error('Connect a wallet first.');
      if (networkPassphrase === 'Test SDF Network ; September 2015' &&
          address === sessionStorage.getItem('sencheq.local-wallet')) {
        const response = await authed<{signedXdr: string}>('/local/sign', {
          method: 'POST', body: JSON.stringify({ xdr }),
        });
        return response.signedXdr;
      }
      if (localStorage.getItem('sencheq.passkey.' + address)) {
        const client = await import('./stellar-treasury');
        return client.signPasskey(address, xdr, networkPassphrase);
      }
      const kit = await loadKit(networkPassphrase);
      const { signedTxXdr } = await kit.signTransaction(xdr, { networkPassphrase, address });
      return signedTxXdr;
    },
    [address]
  );

  const value = useMemo(() => ({ address, busy, error, connect, disconnect, useTestWallet, passkey, sign }), [address, busy, error, connect, disconnect, useTestWallet, passkey, sign]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWallet must be used inside <WalletProvider>');
  return v;
}

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export interface UsdcBalance {
  /** null when the account does not exist or has no USDC trustline. */
  usdc: number | null;
  exists: boolean;
}

/** USDC balance of a Stellar account via Horizon. */
export async function fetchUsdcBalance(
  address: string,
  horizonUrl: string,
  usdc: { code: string; issuer: string }
): Promise<UsdcBalance> {
  const res = await fetch(`${horizonUrl}/accounts/${address}`);
  if (res.status === 404) return { usdc: null, exists: false };
  if (!res.ok) throw new Error('Could not read the wallet balance.');
  const body = (await res.json()) as { balances: Array<{ asset_code?: string; asset_issuer?: string; balance: string }> };
  const b = body.balances.find((x) => x.asset_code === usdc.code && x.asset_issuer === usdc.issuer);
  return { usdc: b ? Number(b.balance) : null, exists: true };
}
