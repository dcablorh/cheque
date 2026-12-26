/**
 * Organization roles and scoped permissions for enterprise payroll.
 * Deny by default: a permission not listed for a role is refused on the API.
 */

export const ORG_ROLES = ['OWNER', 'ADMIN', 'FINANCE', 'APPROVER', 'AUDITOR', 'EMPLOYEE'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ORG_PERMISSIONS = [
  'org.read',
  'org.manage',
  'org.invite',
  'org.members',
  'org.policy.read',
  'org.policy.manage',
  'org.audit.read',
  'recipient.read',
  'recipient.manage',
  'batch.read',
  'batch.create',
  'batch.approve',
  'batch.fund',
  'batch.cancel',
  'treasury.read',
  'treasury.manage',
  'audit.read',
  'audit.export',
  'employee.self',
] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<OrgRole, readonly OrgPermission[]> = {
  OWNER: ORG_PERMISSIONS,
  ADMIN: ORG_PERMISSIONS,
  FINANCE: [
    'org.read',
    'org.audit.read',
    'recipient.read',
    'recipient.manage',
    'batch.read',
    'batch.create',
    'batch.fund',
    'batch.cancel',
    'treasury.read',
    'treasury.manage',
    'audit.read',
    'audit.export',
    'employee.self',
  ],
  APPROVER: ['org.read', 'org.audit.read', 'recipient.read', 'batch.read', 'batch.approve', 'treasury.read', 'employee.self'],
  AUDITOR: [
    'org.read',
    'org.policy.read',
    'org.audit.read',
    'recipient.read',
    'batch.read',
    'treasury.read',
    'audit.read',
    'audit.export',
    'employee.self',
  ],
  EMPLOYEE: ['org.read', 'employee.self'],
};

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && (ORG_ROLES as readonly string[]).includes(value);
}

export function permissionsFor(role: OrgRole): readonly OrgPermission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function can(role: OrgRole, permission: OrgPermission): boolean {
  return permissionsFor(role).includes(permission);
}

export function assertCan(role: OrgRole, permission: OrgPermission): void {
  if (!can(role, permission)) throw new Error(`Role ${role} is not allowed to ${permission}.`);
}

export interface OrganizationPolicy {
  approvalThresholdStroops: bigint;
  approversRequired: number;
  selfApprovalAllowed: boolean;
  claimExpiryDays: number;
}

export const DEFAULT_POLICY: OrganizationPolicy = {
  approvalThresholdStroops: 0n,
  approversRequired: 1,
  selfApprovalAllowed: false,
  claimExpiryDays: 14,
};

export const MAX_APPROVERS_REQUIRED = 5;

/** Validates a partial policy patch and returns normalised fields. */
export function parsePolicyPatch(body: unknown): Partial<OrganizationPolicy> {
  const input = (body ?? {}) as Record<string, unknown>;
  const out: Partial<OrganizationPolicy> = {};

  if (input.approvalThresholdStroops !== undefined) {
    const raw = input.approvalThresholdStroops;
    if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'bigint') {
      throw new Error('approvalThresholdStroops must be an integer string.');
    }
    const text = String(raw);
    if (!/^\d{1,18}$/.test(text)) throw new Error('approvalThresholdStroops must be a non-negative integer.');
    out.approvalThresholdStroops = BigInt(text);
  }
  if (input.approversRequired !== undefined) {
    const n = Number(input.approversRequired);
    if (!Number.isInteger(n) || n < 1 || n > MAX_APPROVERS_REQUIRED) {
      throw new Error(`approversRequired must be between 1 and ${MAX_APPROVERS_REQUIRED}.`);
    }
    out.approversRequired = n;
  }
  if (input.selfApprovalAllowed !== undefined) {
    if (typeof input.selfApprovalAllowed !== 'boolean') throw new Error('selfApprovalAllowed must be a boolean.');
    out.selfApprovalAllowed = input.selfApprovalAllowed;
  }
  if (input.claimExpiryDays !== undefined) {
    const n = Number(input.claimExpiryDays);
    if (!Number.isInteger(n) || n < 1 || n > 90) throw new Error('claimExpiryDays must be between 1 and 90.');
    out.claimExpiryDays = n;
  }
  if (Object.keys(out).length === 0) throw new Error('No policy fields were provided.');
  return out;
}

export interface PolicyEvaluation {
  requiresApproval: boolean;
  approvalsNeeded: number;
}

/**
 * Decides how many distinct approvals a batch of `totalStroops` needs.
 * A zero threshold means every batch needs the configured approver count.
 */
export function evaluateApprovalPolicy(policy: OrganizationPolicy, totalStroops: bigint): PolicyEvaluation {
  if (totalStroops <= 0n) throw new Error('Batch total must be positive.');
  const required = policy.approvalThresholdStroops === 0n || totalStroops >= policy.approvalThresholdStroops;
  return { requiresApproval: required, approvalsNeeded: required ? policy.approversRequired : 0 };
}

export function normalizeOrgName(name: unknown): string {
  const text = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (text.length < 2 || text.length > 120) throw new Error('Organization name must be 2 to 120 characters.');
  return text;
}

export function validateInvitationRole(role: unknown, inviterRole: OrgRole): OrgRole {
  if (!isOrgRole(role)) throw new Error('Unknown role.');
  if (role === 'OWNER' && inviterRole !== 'OWNER') throw new Error('Only an owner can invite another owner.');
  return role;
}
