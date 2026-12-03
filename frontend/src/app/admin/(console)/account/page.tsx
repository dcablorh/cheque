import { requireAdmin } from '@/lib/admin/guard';
import { ROLE_HELP, ROLE_LABEL } from '@/lib/admin/roles';
import { Card, PageHeader } from '@/components/admin/ui';
import { AccountForm } from './AccountForm';

export const dynamic = 'force-dynamic';

export default async function AccountPage({ searchParams }: { searchParams: { updated?: string } }) {
  const me = await requireAdmin();
  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader eyebrow="Signed in as" title={me.name} />
      {searchParams.updated && (
        <p role="status" className="mb-5 rounded-md bg-lime-100 px-4 py-3 text-sm text-green-800">
          Password updated. Other devices have been signed out.
        </p>
      )}
      {me.mustChangePassword && (
        <p role="alert" className="mb-5 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#7A5600]">
          You are using a temporary password. Choose your own before continuing.
        </p>
      )}
      <Card title="Your account" className="mb-5">
        <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
          <dt className="text-ink-mute">Sign-in</dt>
          <dd className="font-bold">{me.identifier}</dd>
          <dt className="text-ink-mute">Role</dt>
          <dd><b>{ROLE_LABEL[me.role]}</b> <span className="text-ink-mute">· {ROLE_HELP[me.role]}</span></dd>
        </dl>
      </Card>
      <Card title="Change password">
        {me.env ? (
          <p className="text-sm text-ink-mute">This is the environment super admin. Change its password in the server environment settings.</p>
        ) : (
          <AccountForm forced={me.mustChangePassword} />
        )}
      </Card>
    </div>
  );
}
