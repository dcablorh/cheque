import { AlertTriangle } from 'lucide-react';
import { requireAdmin } from '@/lib/admin/guard';
import { adminApi } from '@/lib/admin/users-api';
import { backendConfigured } from '@/lib/admin/session';
import { PageHeader } from '@/components/admin/ui';
import { GiveawayManager } from './GiveawayManager';
import type { GiveawayList } from './types';

export const dynamic = 'force-dynamic';

export default async function GiveawaysPage() {
  const me = await requireAdmin('manage_giveaways'); // viewers get a 404 here
  const res = await adminApi<GiveawayList>('/admin/giveaways', { actor: me.actor });
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="One pot, many winners" title="Giveaways" />
      {!res.ok && (
        <p role="alert" className="mb-5 flex items-start gap-2 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#7A5600]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {backendConfigured() ? res.message : 'Giveaways run through the Sencheq API. Set ADMIN_API_URL and ADMIN_API_TOKEN (the same token on the API) to create them.'}
        </p>
      )}
      <GiveawayManager initial={res.ok ? res.data : null} />
    </div>
  );
}
