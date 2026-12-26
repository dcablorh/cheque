import { describe, it, expect } from 'vitest';
import { advanceRunDate, dueAtFor, isPayrollCadence, isScheduleDue, periodKeyFor } from '../src/recurring.js';

describe('recurring payroll schedules', () => {
  it('produces a stable period key per cadence', () => {
    const date = new Date('2026-12-24T10:00:00Z');
    expect(periodKeyFor(date, 'MONTHLY')).toBe('2026-12');
    expect(periodKeyFor(date, 'WEEKLY')).toMatch(/^2026-W\d{2}$/);
    expect(periodKeyFor(date, 'BIWEEKLY')).toContain('-B');
    expect(periodKeyFor(new Date('2026-12-01T00:00:00Z'), 'MONTHLY')).toBe('2026-12');
  });

  it('advances dates correctly across month boundaries', () => {
    expect(advanceRunDate(new Date('2026-01-31T00:00:00Z'), 'MONTHLY').toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(advanceRunDate(new Date('2026-12-24T00:00:00Z'), 'WEEKLY').toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(advanceRunDate(new Date('2026-12-24T00:00:00Z'), 'BIWEEKLY').toISOString().slice(0, 10)).toBe('2027-01-07');
  });

  it('applies cutoff days and due checks', () => {
    const pay = new Date('2026-12-31T00:00:00Z');
    expect(dueAtFor(pay, 2).toISOString().slice(0, 10)).toBe('2026-12-29');
    expect(isScheduleDue(new Date('2026-12-29T00:00:00Z'), new Date('2026-12-29T00:00:00Z'))).toBe(true);
    expect(isScheduleDue(new Date('2026-12-30T00:00:00Z'), new Date('2026-12-29T00:00:00Z'))).toBe(false);
  });

  it('validates cadence and cutoff limits', () => {
    expect(isPayrollCadence('MONTHLY')).toBe(true);
    expect(isPayrollCadence('YEARLY')).toBe(false);
    expect(() => dueAtFor(new Date(), 31)).toThrow();
  });
});
