/**
 * Recurring payroll schedule helpers. A schedule only generates a DRAFT batch for the
 * period; funding and approval always stay explicit.
 */

export const PAYROLL_CADENCES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type PayrollCadence = (typeof PAYROLL_CADENCES)[number];

export function isPayrollCadence(value: unknown): value is PayrollCadence {
  return typeof value === 'string' && (PAYROLL_CADENCES as readonly string[]).includes(value);
}

function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Stable period identifier so a repeated scheduler tick cannot create two drafts. */
export function periodKeyFor(date: Date, cadence: PayrollCadence): string {
  if (cadence === 'MONTHLY') {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (cadence === 'WEEKLY') return isoWeekKey(date);
  // Biweekly: anchor to an even/odd ISO week count since epoch.
  const weeks = Math.floor(date.getTime() / (7 * 86_400_000));
  return `${date.getUTCFullYear()}-B${weeks % 2 === 0 ? '0' : '1'}-${isoWeekKey(date).split('-W')[1]}`;
}

export function advanceRunDate(from: Date, cadence: PayrollCadence): Date {
  const next = new Date(from.getTime());
  if (cadence === 'MONTHLY') {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
    return next;
  }
  const days = cadence === 'WEEKLY' ? 7 : 14;
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Applies a cutoff: the draft is generated `cutoffDays` before the pay date. */
export function dueAtFor(payDate: Date, cutoffDays: number): Date {
  if (!Number.isInteger(cutoffDays) || cutoffDays < 0 || cutoffDays > 30) throw new Error('cutoffDays must be 0 to 30.');
  return new Date(payDate.getTime() - cutoffDays * 86_400_000);
}

export function isScheduleDue(nextRunAt: Date, now: Date): boolean {
  return nextRunAt.getTime() <= now.getTime();
}
