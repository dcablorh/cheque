import { describe, it, expect } from 'vitest';
import {
  DEFAULT_POLICY,
  ORG_PERMISSIONS,
  ORG_ROLES,
  can,
  evaluateApprovalPolicy,
  isOrgRole,
  normalizeOrgName,
  parsePolicyPatch,
  permissionsFor,
  validateInvitationRole,
} from '../src/organizations.js';

describe('organization roles', () => {
  it('recognises only the six defined roles', () => {
    for (const role of ORG_ROLES) expect(isOrgRole(role)).toBe(true);
    expect(isOrgRole('SUPERADMIN')).toBe(false);
    expect(isOrgRole(undefined)).toBe(false);
  });

  it('denies by default and keeps auditors read-only', () => {
    expect(can('AUDITOR', 'audit.read')).toBe(true);
    expect(can('AUDITOR', 'audit.export')).toBe(true);
    expect(can('AUDITOR', 'batch.fund')).toBe(false);
    expect(can('AUDITOR', 'batch.create')).toBe(false);
    expect(can('APPROVER', 'batch.approve')).toBe(true);
    expect(can('APPROVER', 'batch.create')).toBe(false);
    expect(can('FINANCE', 'batch.create')).toBe(true);
    expect(can('FINANCE', 'batch.approve')).toBe(false);
    expect(can('EMPLOYEE', 'batch.read')).toBe(false);
    expect(can('EMPLOYEE', 'employee.self')).toBe(true);
    expect(can('OWNER', 'org.policy.manage')).toBe(true);
    expect(can('ADMIN', 'org.members')).toBe(true);
  });

  it('only grants owner/admin the full permission list', () => {
    expect(permissionsFor('OWNER')).toHaveLength(ORG_PERMISSIONS.length);
    expect(permissionsFor('ADMIN')).toHaveLength(ORG_PERMISSIONS.length);
    expect(permissionsFor('EMPLOYEE').length).toBeLessThan(5);
  });

  it('restricts who can invite an owner', () => {
    expect(validateInvitationRole('FINANCE', 'OWNER')).toBe('FINANCE');
    expect(validateInvitationRole('OWNER', 'OWNER')).toBe('OWNER');
    expect(() => validateInvitationRole('OWNER', 'ADMIN')).toThrow(/owner/i);
    expect(() => validateInvitationRole('ROOT', 'OWNER')).toThrow(/role/i);
  });
});

describe('organization policies', () => {
  it('requires approvals for every batch when threshold is zero', () => {
    expect(evaluateApprovalPolicy({ ...DEFAULT_POLICY, approversRequired: 2 }, 1n)).toEqual({
      requiresApproval: true,
      approvalsNeeded: 2,
    });
  });

  it('only requires approvals at or above the threshold', () => {
    const policy = { ...DEFAULT_POLICY, approvalThresholdStroops: 1000n, approversRequired: 3 };
    expect(evaluateApprovalPolicy(policy, 999n)).toEqual({ requiresApproval: false, approvalsNeeded: 0 });
    expect(evaluateApprovalPolicy(policy, 1000n)).toEqual({ requiresApproval: true, approvalsNeeded: 3 });
  });

  it('validates policy patches strictly', () => {
    expect(parsePolicyPatch({ approversRequired: 2, selfApprovalAllowed: true })).toEqual({
      approversRequired: 2,
      selfApprovalAllowed: true,
    });
    expect(parsePolicyPatch({ approvalThresholdStroops: '25000000' }).approvalThresholdStroops).toBe(25_000_000n);
    expect(() => parsePolicyPatch({ approversRequired: 0 })).toThrow();
    expect(() => parsePolicyPatch({ approversRequired: 6 })).toThrow();
    expect(() => parsePolicyPatch({ approvalThresholdStroops: '-1' })).toThrow();
    expect(() => parsePolicyPatch({ claimExpiryDays: 91 })).toThrow();
    expect(() => parsePolicyPatch({ selfApprovalAllowed: 'yes' })).toThrow();
    expect(() => parsePolicyPatch({})).toThrow(/no policy/i);
  });

  it('normalises organization names', () => {
    expect(normalizeOrgName('  Acme   Payroll ')).toBe('Acme Payroll');
    expect(() => normalizeOrgName('A')).toThrow();
    expect(() => normalizeOrgName('')).toThrow();
  });
});
