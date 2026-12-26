'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { useEffect, useState } from 'react';
import { publicApi, type AppConfig } from '@/lib/api';

type Message = { to: string; subject: string; text: string };

export function TestInbox({ onAddress }: { onAddress?: (address: string) => void }) {
  const [local, setLocal] = useState<AppConfig['localTestnet']>();
  const [messages, setMessages] = useState<Message[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
    publicApi.get<AppConfig>('/config').then(c => setLocal(c.localTestnet)).catch(() => undefined);
  }, []);
  if (!local) return null;
  async function refresh() {
    try {
      const result = await publicApi.get<{ messages: Message[] }>('/local/inbox');
      setMessages(result.messages);
      setError('');
    } catch { setError('Could not load the local inbox. Try again.'); }
  }
  return <div className="my-4 rounded-xl border border-green-900/15 bg-white p-4 text-sm text-green-900">
    <strong><FlowMark name="inbox" /> Local testnet inbox</strong>
    <p className="my-2">Use sample emails. Codes and claim links stay on this computer.</p>
    <button type="button" className="mr-5 min-h-11 font-bold underline" onClick={refresh}>
      {messages ? 'Refresh inbox' : 'Show messages'}
    </button>
    {onAddress && local.recipient && <button type="button" className="min-h-11 font-bold underline"
      onClick={() => onAddress(local.recipient!)}>Use test recipient</button>}
    {error && <p role="alert">{error}</p>}
    {messages && <div className="max-h-60 overflow-auto">
      {!messages.length && <p>No messages yet.</p>}
      {messages.map((msg, index) => <details className="border-t py-3" key={msg.subject + index}>
        <summary className="cursor-pointer break-words">{msg.to} · <FlowMark name="notification" /> {msg.subject}</summary>
        <p className="mt-2 whitespace-pre-wrap break-words">{msg.text}</p>
        {msg.text.match(/http:\/\/localhost:3100\/c\/[\w-]+/)?.map(link =>
          <a key={link} className="inline-block py-2 font-bold underline" target="_blank" rel="noreferrer" href={link}>Open claim</a>)}
      </details>)}
    </div>}
  </div>;
}
