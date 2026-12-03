import { AlertTriangle } from 'lucide-react';
import { requireSuperAdmin } from '@/lib/admin/guard';
import { envSuperAdmins, backendConfigured } from '@/lib/admin/session';
import { adminApi, type AdminRecord, type AuditEvent } from '@/lib/admin/users-api';
import { PageHeader } from '@/components/admin/ui';
import { AdminManager } from './AdminManager';

export const dynamic = 'force-dynamic';

export default async function AdminsPage() {
  const me = await requireSuperAdmin(); // regular admins and viewers get a 404 here
  const [list, audit] = await Promise.all([
    adminApi<{ admins: AdminRecord[] }>('/admin/users', { actor: me.actor }),
    adminApi<{ events: AuditEvent[] }>('/admin/audit?limit=150', { actor: me.actor }),
  ]);
  const env = envSuperAdmins()[0];
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="Super admin" title="Admins" />
      {!list.ok ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#7A5600]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {backendConfigured() ? list.message : 'Admin accounts are stored in the Sencheq API database. Set ADMIN_API_URL and ADMIN_API_TOKEN (the same token on the API) to manage admins.'}
        </p>
      ) : (
        <AdminManager admins={list.data.admins} events={audit.ok ? audit.data.events : []} meId={me.id} envAdmin={env ? { identifier: env.identifier === 'owner' ? 'ADMIN_PASSWORD fallback' : env.identifier, name: env.name } : null} />
      )}
    </div>
  );
}
