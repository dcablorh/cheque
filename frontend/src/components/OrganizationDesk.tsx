'use client';

import { useCallback, useEffect, useState } from 'react';
import { authed } from '@/lib/api';

interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  network: string;
  role: string;
  memberCount: number;
  permissions: string[];
}
interface OrgDetail {
  organization: { id: string; name: string; slug: string; network: string };
  role: string;
  permissions: string[];
  policy: {
    approvalThresholdStroops: string;
    approversRequired: number;
    selfApprovalAllowed: boolean;
    claimExpiryDays: number;
  } | null;
  members: { userId: string; email: string; name: string | null; role: string; status: string }[];
  invitations: { id: string; email: string; role: string; expiresAt: string }[];
}
interface AuditEvent {
  id: string;
  action: string;
  outcome: string;
  entityType: string | null;
  createdAt: string;
}

const ROLES = ['ADMIN', 'FINANCE', 'APPROVER', 'AUDITOR', 'EMPLOYEE'];

function usdcToStroops(value: string): string {
  const text = value.trim();
  if (!/^\d{1,12}(\.\d{1,7})?$/.test(text)) return '';
  const [whole, frac = ''] = text.split('.');
  return (BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, '0'))).toString();
}
function stroopsToUsdc(value: string): string {
  const n = BigInt(value || '0');
  const whole = n / 10_000_000n;
  const frac = (n % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function OrganizationDesk() {
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [orgId, setOrgId] = useState('');
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newName, setNewName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('FINANCE');
  const [threshold, setThreshold] = useState('');
  const [approvers, setApprovers] = useState('1');
  const [selfApproval, setSelfApproval] = useState(false);
  const [expiryDays, setExpiryDays] = useState('14');

  const loadOrgs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authed<{ organizations: OrgSummary[] }>('/organizations');
      setOrgs(res.organizations);
      setOrgId((current) => current || res.organizations[0]?.id || '');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOrg = useCallback(async (id: string) => {
    if (!id) return;
    setError('');
    try {
      const [detailRes, auditRes] = await Promise.all([
        authed<OrgDetail>(`/organizations/${id}`),
        authed<{ events: AuditEvent[] }>(`/organizations/${id}/audit?limit=25`).catch(() => ({ events: [] })),
      ]);
      setDetail(detailRes);
      setEvents(auditRes.events);
      setThreshold(detailRes.policy ? stroopsToUsdc(detailRes.policy.approvalThresholdStroops) : '');
      setApprovers(String(detailRes.policy?.approversRequired ?? 1));
      setSelfApproval(detailRes.policy?.selfApprovalAllowed ?? false);
      setExpiryDays(String(detailRes.policy?.claimExpiryDays ?? 14));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { void loadOrgs(); }, [loadOrgs]);
  useEffect(() => { if (orgId) void loadOrg(orgId); }, [orgId, loadOrg]);

  async function createOrg(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authed<{ organization: OrgSummary }>('/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: newName }),
      });
      setNewName('');
      setOrgs((list) => [...list, res.organization]);
      setOrgId(res.organization.id);
      setNotice('Workspace created.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    setNotice('');
    try {
      const res = await authed<{ invitation: { token: string } }>(`/organizations/${detail.organization.id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail('');
      setNotice(`Invitation created. Share the invite token with ${inviteEmail}: ${res.invitation.token}`);
      await loadOrg(detail.organization.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function savePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    setNotice('');
    try {
      const stroops = threshold.trim() === '' ? '0' : usdcToStroops(threshold);
      if (stroops === '') throw new Error('Threshold must be a positive USDC amount or empty.');
      await authed(`/organizations/${detail.organization.id}/policies`, {
        method: 'PATCH',
        body: JSON.stringify({
          approvalThresholdStroops: stroops,
          approversRequired: Number(approvers),
          selfApprovalAllowed: selfApproval,
          claimExpiryDays: Number(expiryDays),
        }),
      });
      setNotice('Policy saved.');
      await loadOrg(detail.organization.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function changeRole(userId: string, role: string) {
    if (!detail) return;
    setError('');
    try {
      await authed(`/organizations/${detail.organization.id}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await loadOrg(detail.organization.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const canManagePolicy = detail?.permissions.includes('org.policy.manage') ?? false;
  const canInvite = detail?.permissions.includes('org.invite') ?? false;
  const canManageMembers = detail?.permissions.includes('org.members') ?? false;

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Workspace</h2>
            <p className="text-sm text-ink-mute">Organizations keep payroll, treasury and audit scoped to one business. Testnet only.</p>
          </div>
          {orgs.length > 0 && (
            <label className="min-w-[220px]">
              <span className="label">Active organization</span>
              <select className="field" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
                {orgs.map((org) => (
                  <option key={org.id} value={org.id}>{org.name} · {org.role}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {notice && <p role="status" className="rounded-md border border-green-700/20 bg-lime-100 px-4 py-3 text-sm">{notice}</p>}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-cedi/25 bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
            <span>{error}</span>
            <button className="font-semibold underline underline-offset-4" onClick={() => { void loadOrgs(); if (orgId) void loadOrg(orgId); }}>Retry</button>
          </div>
        )}
        {loading ? (
          <p>Loading organizations…</p>
        ) : orgs.length === 0 ? (
          <form onSubmit={createOrg} className="space-y-3 rounded-xl border border-dashed p-4">
            <h3 className="font-semibold">Create your first business workspace</h3>
            <label className="block">
              <span className="label">Organization name</span>
              <input className="field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Acme Payroll Ltd" required minLength={2} />
            </label>
            <button className="btn-primary" type="submit">Create workspace</button>
          </form>
        ) : (
          <form onSubmit={createOrg} className="flex flex-wrap items-end gap-3">
            <label className="min-w-[220px] flex-1">
              <span className="label">New organization</span>
              <input className="field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Another business" required minLength={2} />
            </label>
            <button className="btn-ghost" type="submit">Add workspace</button>
          </form>
        )}
      </section>

      {detail && (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card space-y-4 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold">Members</h2>
                <span className="pill-tag">{detail.role}</span>
              </div>
              <ul className="space-y-3">
                {detail.members.map((member) => (
                  <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 last:border-0 last:pb-0">
                    <div>
                      <p className="font-medium">{member.name || member.email}</p>
                      <p className="text-[13px] text-ink-mute">{member.email}</p>
                    </div>
                    {canManageMembers ? (
                      <select
                        aria-label={`Role for ${member.email}`}
                        className="field !h-10 !w-auto"
                        value={member.role}
                        onChange={(e) => void changeRole(member.userId, e.target.value)}
                      >
                        {['OWNER', ...ROLES].map((role) => <option key={role} value={role}>{role}</option>)}
                      </select>
                    ) : (
                      <span className="pill-tag">{member.role}</span>
                    )}
                  </li>
                ))}
              </ul>
              {canInvite && (
                <form onSubmit={invite} className="space-y-3 rounded-xl border border-dashed p-4">
                  <h3 className="font-semibold">Invite a teammate</h3>
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                    <label>
                      <span className="label">Email</span>
                      <input className="field" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required />
                    </label>
                    <label>
                      <span className="label">Role</span>
                      <select className="field" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                        {ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
                      </select>
                    </label>
                  </div>
                  <button className="btn-primary" type="submit">Create invitation</button>
                </form>
              )}
              {detail.invitations.length > 0 && (
                <div>
                  <h3 className="mb-2 font-semibold">Pending invitations</h3>
                  <ul className="space-y-1 text-sm">
                    {detail.invitations.map((inv) => (
                      <li key={inv.id}>{inv.email} · {inv.role} · expires {new Date(inv.expiresAt).toLocaleDateString()}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="card space-y-4 p-5 sm:p-6">
              <h2 className="text-xl font-bold">Approval policy</h2>
              {!canManagePolicy && <p className="text-sm text-ink-mute">Read-only. An owner or admin can change approvals.</p>}
              <form onSubmit={savePolicy} className="space-y-4">
                <label className="block">
                  <span className="label">Approval threshold (USDC)</span>
                  <input className="field" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="0 = every batch needs approval" disabled={!canManagePolicy} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className="label">Approvals required</span>
                    <input className="field" type="number" min={1} max={5} value={approvers} onChange={(e) => setApprovers(e.target.value)} disabled={!canManagePolicy} />
                  </label>
                  <label>
                    <span className="label">Claim expiry (days)</span>
                    <input className="field" type="number" min={1} max={90} value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} disabled={!canManagePolicy} />
                  </label>
                </div>
                <label className="flex min-h-[44px] items-center gap-3">
                  <input type="checkbox" checked={selfApproval} onChange={(e) => setSelfApproval(e.target.checked)} disabled={!canManagePolicy} />
                  <span>Allow the batch creator to approve their own batch</span>
                </label>
                {canManagePolicy && <button className="btn-primary" type="submit">Save policy</button>}
              </form>
            </section>
          </div>

          <section className="card space-y-4 p-5 sm:p-6">
            <h2 className="text-xl font-bold">Audit trail</h2>
            {events.length === 0 ? (
              <p className="text-sm text-ink-mute">No activity recorded yet. Creating, approving and exporting payroll adds entries here.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-[13px] uppercase tracking-wide text-ink-mute">
                      <th className="py-2 pr-4">When</th>
                      <th className="py-2 pr-4">Action</th>
                      <th className="py-2 pr-4">Entity</th>
                      <th className="py-2">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">{new Date(event.createdAt).toLocaleString()}</td>
                        <td className="py-2 pr-4 font-mono text-[13px]">{event.action}</td>
                        <td className="py-2 pr-4">{event.entityType ?? '—'}</td>
                        <td className="py-2">{event.outcome}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
