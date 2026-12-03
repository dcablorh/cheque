'use client';

import { useEffect, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { Copy, KeyRound, Mail, MailPlus, Trash2, UserCheck, UserX, UserPlus } from 'lucide-react';
import { manageAdmins, type ManageState } from './actions';
import { ROLE_HELP, ROLE_LABEL, type AdminRole } from '@/lib/admin/roles';
import { AUDIT_LABEL } from '@/lib/admin/roles';
import type { AdminRecord, AuditEvent } from '@/lib/admin/users-api';
import { PasswordInput } from '@/components/PasswordInput';

const ROLES: AdminRole[] = ['super_admin', 'admin', 'viewer'];

function Submit({ children, className = '', title }: { children: React.ReactNode; className?: string; title?: string }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} title={title} className={`inline-flex h-8 items-center gap-1.5 rounded-full border border-green-900/15 px-3 text-xs font-bold hover:border-green-900/40 disabled:opacity-50 ${className}`}>
      {children}
    </button>
  );
}

function Banner({ state }: { state: ManageState }) {
  const [copied, setCopied] = useState(false);
  if (!state.message) return null;
  return (
    <div data-testid="banner" role={state.ok ? 'status' : 'alert'} className={`mb-5 rounded-md px-4 py-3 text-sm ${state.ok ? 'bg-lime-100 text-green-800' : 'bg-danger-100 text-[#7A150C]'}`}>
      <p className="font-medium">{state.message}</p>
      {state.secret && (
        <div className="mt-3 rounded-md bg-white/70 p-3">
          <p className="text-[11px] font-bold uppercase tracking-[.1em] text-ink-mute">{state.secret.label} · shown once</p>
          <div className="mt-1 flex items-center gap-2">
            <code data-testid="secret" className="min-w-0 flex-1 break-all font-mono text-[13px] text-green-900">{state.secret.value}</code>
            <button
              type="button"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-green-900 px-3 text-xs font-bold text-cream-100"
              onClick={() => { navigator.clipboard?.writeText(state.secret!.value); setCopied(true); }}
            >
              <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function when(iso: string | null): string {
  if (!iso) return 'Never';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' GMT';
}

function fullWhen(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(iso)) + ' GMT';
}

function detailText(e: AuditEvent): string {
  const d = e.detail ?? {};
  if (e.action === 'role_changed') return `${d.from} → ${d.to}`;
  if (e.action === 'admin_created') return `${d.role}${d.credential ? ` · ${d.credential === 'invite' ? 'invite link' : 'temporary password'}` : ''}${d.emailSent === true ? ' · email sent' : d.emailSent === false ? ' · email not sent' : ''}`;
  if (e.action === 'password_reset') return String(d.credential === 'email' ? 'emailed link' : 'temporary password');
  if (e.action === 'admin_removed') return String(d.role ?? '');
  return '';
}

function StatusBadge({ a }: { a: AdminRecord }) {
  const [label, cls] = a.disabled
    ? ['Disabled', 'bg-green-900/5 text-ink-soft']
    : a.locked
      ? ['Locked', 'bg-danger-100 text-[#9C1D12]']
      : !a.hasPassword
        ? [a.pendingInvite ? 'Invite pending' : 'Invite expired', 'bg-warning-100 text-[#7A5600]']
        : a.mustChangePassword
          ? ['Must change password', 'bg-warning-100 text-[#7A5600]']
          : ['Active', 'bg-lime-100 text-green-800'];
  return <span className={`inline-flex h-[24px] items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold ${cls}`}>{label}</span>;
}

export function AdminManager({
  admins: initialAdmins,
  events: initialEvents,
  meId,
  envAdmin,
}: {
  admins: AdminRecord[];
  events: AuditEvent[];
  meId: string;
  envAdmin: { identifier: string; name: string } | null;
}) {
  const [state, action] = useFormState<ManageState, FormData>(manageAdmins, {});
  const admins = state.admins ?? initialAdmins;
  const events = state.events ?? initialEvents;
  const [mode, setMode] = useState<'invite' | 'password'>('invite');
  const [fields, setFields] = useState({ identifier: '', name: '', role: 'admin', password: '' });
  // Keep what was typed when the server says no; clear it once the admin has been added.
  useEffect(() => {
    if (state.ok && state.nonce) setFields({ identifier: '', name: '', role: 'admin', password: '' });
  }, [state.ok, state.nonce]);
  const hidden = (a: AdminRecord) => (
    <>
      <input type="hidden" name="id" value={a.id} />
      <input type="hidden" name="label" value={a.identifier} />
    </>
  );

  return (
    <div>
      <Banner key={state.nonce} state={state} />

      <section className="card mb-5 p-5 sm:p-6">
        <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold uppercase tracking-[.08em] text-green-900">
          <UserPlus className="h-4 w-4" /> Add an admin
        </h2>
        <p className="mb-4 text-sm text-ink-mute">
          {mode === 'invite' ? 'They get an email with a one-time link (valid 48 hours) to set their own password.' : 'You set a temporary password and share it yourself. They must change it at first sign-in.'}
        </p>
        <form action={action} className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_auto]">
          <input type="hidden" name="intent" value="create" />
          <input type="hidden" name="mode" value={mode} />
          <label className="block">
            <span className="label">Email or username</span>
            <input name="identifier" required autoCapitalize="none" spellCheck={false} placeholder="ama@sencheq.com" className="field !h-12" value={fields.identifier} onChange={(e) => setFields({ ...fields, identifier: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">Name</span>
            <input name="name" placeholder="Ama Mensah" className="field !h-12" value={fields.name} onChange={(e) => setFields({ ...fields, name: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">Role</span>
            <select name="role" value={fields.role} onChange={(e) => setFields({ ...fields, role: e.target.value })} className="field !h-12">
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button className="btn-primary !h-12 w-full whitespace-nowrap">{mode === 'invite' ? 'Send invite' : 'Create admin'}</button>
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="inline-flex items-center gap-2 font-bold"><input type="radio" checked={mode === 'invite'} onChange={() => setMode('invite')} /> Email invite link</label>
              <label className="inline-flex items-center gap-2 font-bold"><input type="radio" checked={mode === 'password'} onChange={() => setMode('password')} /> Temporary password</label>
              {mode === 'password' && (
                <PasswordInput name="password" minLength={12} placeholder="Leave blank to generate one" autoComplete="off" className="field !h-10 text-sm" wrapperClassName="w-full max-w-[280px]" value={fields.password} onChange={(e) => setFields({ ...fields, password: e.target.value })} />
              )}
            </div>
            <p className="mt-2 text-xs text-ink-mute">{ROLES.map((r) => `${ROLE_LABEL[r]}: ${ROLE_HELP[r]}`).join('  ·  ')}</p>
          </div>
        </form>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="mb-4 text-[15px] font-bold uppercase tracking-[.08em] text-green-900">Admins ({admins.length + (envAdmin ? 1 : 0)})</h2>
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm" data-testid="admins-table">
            <thead>
              <tr className="border-b border-green-900/10 text-[11px] font-bold uppercase tracking-[.1em] text-ink-mute">
                {['Admin', 'Role', 'Status', 'Last sign-in', 'Added by', 'Actions'].map((h) => <th key={h} className="whitespace-nowrap px-5 py-2.5 sm:px-6">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-green-900/5">
              {envAdmin && (
                <tr>
                  <td className="px-5 py-3 sm:px-6"><b>{envAdmin.name}</b><span className="block text-xs text-ink-mute">{envAdmin.identifier}</span></td>
                  <td className="px-5 py-3 font-bold sm:px-6">{ROLE_LABEL.super_admin}</td>
                  <td className="px-5 py-3 sm:px-6"><span className="inline-flex h-[24px] items-center rounded-full bg-green-900 px-2.5 text-xs font-bold text-lime-400">Environment</span></td>
                  <td className="px-5 py-3 text-ink-mute sm:px-6" colSpan={2}>Break-glass account, always available</td>
                  <td className="px-5 py-3 text-xs text-ink-mute sm:px-6">Managed in server environment</td>
                </tr>
              )}
              {admins.map((a) => {
                const isMe = a.id === meId;
                return (
                  <tr key={a.id} data-admin={a.identifier}>
                    <td className="px-5 py-3 sm:px-6"><b>{a.name}</b>{isMe && <span className="ml-1.5 rounded-full bg-pink-100 px-2 py-0.5 text-[10px] font-bold text-[#8A1F6E]">You</span>}<span className="block text-xs text-ink-mute">{a.identifier}</span></td>
                    <td className="px-5 py-3 sm:px-6">
                      <form action={action}>
                        <input type="hidden" name="intent" value="role" />
                        {hidden(a)}
                        <select
                          name="role"
                          defaultValue={a.role}
                          disabled={isMe}
                          title={isMe ? 'You cannot change your own role' : undefined}
                          onChange={(e) => e.currentTarget.form?.requestSubmit()}
                          className="h-9 rounded-full border border-green-900/15 bg-white px-3 text-xs font-bold disabled:opacity-60"
                        >
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                      </form>
                    </td>
                    <td className="px-5 py-3 sm:px-6"><StatusBadge a={a} /></td>
                    <td className="whitespace-nowrap px-5 py-3 text-ink-soft sm:px-6">{when(a.lastLoginAt)}</td>
                    <td className="px-5 py-3 text-xs text-ink-mute sm:px-6">{a.createdBy ?? '—'}</td>
                    <td className="px-5 py-3 sm:px-6">
                      <div className="flex flex-wrap gap-1.5">
                        {!a.hasPassword && !a.disabled && (
                          <form action={action}><input type="hidden" name="intent" value="resend" />{hidden(a)}<Submit title="Send a fresh one-time invite email"><MailPlus className="h-3.5 w-3.5" /> Resend invite</Submit></form>
                        )}
                        {a.hasPassword && a.identifier.includes('@') && (
                          <form action={action}><input type="hidden" name="intent" value="reset_email" />{hidden(a)}<Submit title="Email a one-time password reset link"><Mail className="h-3.5 w-3.5" /> Send reset link</Submit></form>
                        )}
                        <form action={action} onSubmit={(e) => { if (!confirm(`Reset the password for ${a.identifier}? They will be signed out and get a temporary password.`)) e.preventDefault(); }}>
                          <input type="hidden" name="intent" value="reset_temp" />{hidden(a)}<Submit title="Set a new temporary password"><KeyRound className="h-3.5 w-3.5" /> Temp password</Submit>
                        </form>
                        {!isMe && (
                          <form action={action}><input type="hidden" name="intent" value={a.disabled ? 'enable' : 'disable'} />{hidden(a)}
                            <Submit>{a.disabled ? <><UserCheck className="h-3.5 w-3.5" /> Enable</> : <><UserX className="h-3.5 w-3.5" /> Disable</>}</Submit></form>
                        )}
                        {!isMe && (
                          <form action={action} onSubmit={(e) => { if (!confirm(`Remove ${a.identifier} permanently?`)) e.preventDefault(); }}>
                            <input type="hidden" name="intent" value="remove" />{hidden(a)}<Submit className="!border-cedi/40 text-cedi"><Trash2 className="h-3.5 w-3.5" /> Remove</Submit>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mt-5 p-5 sm:p-6">
        <h2 className="mb-4 text-[15px] font-bold uppercase tracking-[.08em] text-green-900">Audit log</h2>
        {events.length ? (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm" data-testid="audit-table">
              <thead>
                <tr className="border-b border-green-900/10 text-[11px] font-bold uppercase tracking-[.1em] text-ink-mute">
                  {['When', 'Who', 'Did what', 'To', 'Detail'].map((h) => <th key={h} className="whitespace-nowrap px-5 py-2.5 sm:px-6">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-green-900/5">
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft sm:px-6">{fullWhen(e.at)}</td>
                    <td className="px-5 py-2.5 font-medium sm:px-6">{e.actor}</td>
                    <td className="whitespace-nowrap px-5 py-2.5 font-bold sm:px-6">{AUDIT_LABEL[e.action] ?? e.action}</td>
                    <td className="px-5 py-2.5 sm:px-6">{e.target ?? '—'}</td>
                    <td className="px-5 py-2.5 text-ink-mute sm:px-6">{detailText(e) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-ink-mute">No admin activity recorded yet.</p>
        )}
      </section>
    </div>
  );
}
