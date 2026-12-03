'use client';

import { useFormState } from 'react-dom';
import { changePassword, type AccountState } from './actions';

export function AccountForm({ forced }: { forced: boolean }) {
  const [state, action] = useFormState<AccountState, FormData>(changePassword, {});
  return (
    <form action={action} className="max-w-[420px] space-y-4">
      <label className="block">
        <span className="label">{forced ? 'Temporary password' : 'Current password'}</span>
        <input name="current" type="password" required autoComplete="current-password" className="field" />
      </label>
      <label className="block">
        <span className="label">New password (12+ characters)</span>
        <input name="next" type="password" required minLength={12} autoComplete="new-password" className="field" />
      </label>
      <label className="block">
        <span className="label">Confirm new password</span>
        <input name="confirm" type="password" required minLength={12} autoComplete="new-password" className="field" />
      </label>
      {state.message && (
        <p role={state.ok ? 'status' : 'alert'} className={`rounded-md px-4 py-3 text-sm ${state.ok ? 'bg-lime-100 text-green-800' : 'bg-danger-100 text-[#7A150C]'}`}>
          {state.message}
        </p>
      )}
      <button className="btn-primary">Update password</button>
    </form>
  );
}
