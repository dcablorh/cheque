'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { useState } from 'react';
import { sealReport } from '@/lib/audit';

export function PrivateRun() {
  const [token, setToken] = useState('');
  const [owner, setOwner] = useState('');
  const [raw, setRaw] = useState('');
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('');

  async function prepare() {
    setMessage('');
    try {
      const { StrKey } = await import('@stellar/stellar-sdk');
      if (!StrKey.isValidContract(token) || !StrKey.isValidEd25519PublicKey(owner)) throw new Error('Check token and payer addresses.');
      const seen = new Set<string>();
      let total = BigInt(0);
      const payments = raw.trim().split(/\r?\n/).map((line, i) => {
        const fields = line.split(/[,\t]/).map(value => value.trim());
        const [address, amount] = fields;
        if (fields.length !== 2 || !StrKey.isValidEd25519PublicKey(address) || seen.has(address) || address === owner ||
            !/^\d{1,10}(\.\d{1,7})?$/.test(amount) || Number(amount) <= 0) throw new Error('Check row ' + (i + 1));
        seen.add(address);
        const [whole, fraction = ''] = amount.split('.');
        total += BigInt(whole + fraction.padEnd(7, '0'));
        return { address, amount };
      });
      if (payments.length > 250) throw new Error('Maximum 250 recipients per run.');
      const digits = String(total).padStart(8, '0');
      if (!confirm('Prepare ' + payments.length + ' payments totaling ' + digits.slice(0,-7) + '.' + digits.slice(-7) + ' test tokens?')) return;
      const run = await sealReport({ token, owner, payments, id: crypto.randomUUID() });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([run.file], { type: 'application/json' }));
      link.download = 'private-run.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      setKey(run.viewingKey);
    } catch (e) { setMessage((e as Error).message); }
  }

  return <details className="rounded-3xl border bg-white p-5">
    <summary className="cursor-pointer font-bold"><FlowMark name="privateRun" /> Confidential token payroll · Testnet</summary>
    <div className="mt-4 space-y-4">
      <p>Prepare an encrypted file for the local Noir prover. Each recipient needs a registered confidential token account. Transfers settle directly to those accounts.</p>
      <label className="block">Token contract<input className="field" placeholder="C…" value={token} onChange={e => setToken(e.target.value.trim())} /></label>
      <label className="block">Registered payer<input className="field" placeholder="G…" value={owner} onChange={e => setOwner(e.target.value.trim())} /></label>
      <label className="block">Recipient address and amount per line<textarea className="field" placeholder="G…,100.00" value={raw} onChange={e => setRaw(e.target.value)} /></label>
      <button className="btn-primary" onClick={prepare}>Export encrypted run</button>
      {message && <p role="alert">{message}</p>}
      {key && <div>Keep this file key private. Set CT_RUN_KEY on the signer device and run the confidential payroll command with the downloaded file.
        <code className="block select-all break-all p-2">{key}</code>
        <code className="block break-all">node integrations/confidential/payroll.mjs payroll private-run.json</code>
      </div>}
    </div>
  </details>;
}
