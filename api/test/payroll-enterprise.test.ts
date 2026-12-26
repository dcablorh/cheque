import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { getPool, generateAuditorKeyPair } from '@cheque/core';
import { runDuePayrollSchedules } from '../src/recurring-service.js';
import { verifyPayrollFunding } from '../src/payroll-funding.js';
import { verifyPayrollClaim } from '../src/payroll-claim-verification.js';

vi.mock('../src/payroll-funding.js', () => ({ verifyPayrollFunding: vi.fn() }));
vi.mock('../src/payroll-claim-verification.js', () => ({ verifyPayrollClaim: vi.fn() }));

const runDb = process.env.RUN_DB_TESTS === '1';
const suite = runDb ? describe : describe.skip;

const CONTRACT = 'C' + 'A'.repeat(55);
const txHash = () => crypto.randomBytes(32).toString('hex');

suite('enterprise payroll integration', () => {
  let app: FastifyInstance;
  let serverInstance: any;
  const pool = getPool();

  async function signIn(email: string): Promise<string> {
    const request = await app.inject({
      method: 'POST',
      url: '/api/auth/email/otp/request',
      payload: { email },
    });
    expect(request.statusCode).toBe(200);
    const sent = serverInstance.outboundEmail.filter((m: { to: string }) => m.to === email).at(-1);
    const otp = sent.text.match(/\b\d{6}\b/)[0];
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/email/otp/verify',
      payload: { email, otp, name: 'Integration User' },
    });
    expect(verify.statusCode).toBe(200);
    return verify.json().accessToken;
  }

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  beforeAll(async () => {
    serverInstance = await buildApp();
    app = serverInstance.app;
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs org invite, batch approval, funding, claim, reconciliation and schedules', async () => {
    const suffix = crypto.randomBytes(5).toString('hex');
    const ownerEmail = `owner-${suffix}@example.com`;
    const approverEmail = `approver-${suffix}@example.com`;
    const employeeEmail = `employee-${suffix}@example.com`;
    const owner = await signIn(ownerEmail);
    const approver = await signIn(approverEmail);

    const orgRes = await app.inject({
      method: 'POST',
      url: '/api/organizations',
      headers: auth(owner),
      payload: { name: `Acme ${suffix}` },
    });
    expect(orgRes.statusCode).toBe(201);
    const orgId = orgRes.json().organization.id;

    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/invitations`,
      headers: auth(owner),
      payload: { email: approverEmail, role: 'APPROVER' },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteToken = inviteRes.json().invitation.token;

    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/invitations/accept`,
      headers: auth(approver),
      payload: { token: inviteToken },
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.json().role).toBe('APPROVER');

    const auditor = generateAuditorKeyPair();
    const batchRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches`,
      headers: auth(owner),
      payload: {
        label: 'March payroll',
        tokenContract: CONTRACT,
        vaultContract: CONTRACT,
        auditorPublicKey: auditor.publicKeyHex,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        rows: [{ employeeRef: employeeEmail, employeeName: 'Employee One', amount: '100.00' }],
      },
    });
    expect(batchRes.statusCode).toBe(201);
    const created = batchRes.json();
    const batchId = created.batch.id;
    const claimToken = created.rows[0].claimToken ?? created.rows[0].claimLink.split('/').pop();
    const commitmentHex = created.rows[0].commitmentHex;

    const earlyClaim = await app.inject({
      method: 'POST',
      url: `/api/payroll/claim/${claimToken}`,
    });
    expect(earlyClaim.statusCode).toBe(410);

    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/submit`,
      headers: auth(owner),
      payload: {},
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().batch.status).toBe('AWAITING_APPROVAL');

    const selfApprove = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/approve`,
      headers: auth(owner),
      payload: { decision: 'APPROVED' },
    });
    expect(selfApprove.statusCode).toBe(403);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/approve`,
      headers: auth(approver),
      payload: { decision: 'APPROVED' },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().batch.status).toBe('APPROVED');

    const duplicateApprove = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/approve`,
      headers: auth(approver),
      payload: { decision: 'APPROVED' },
    });
    expect(duplicateApprove.statusCode).toBe(409);

    const intentRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/funding-intents`,
      headers: auth(owner),
      payload: {},
    });
    expect(intentRes.statusCode).toBe(201);
    const intentId = intentRes.json().fundingIntent.id;

    vi.mocked(verifyPayrollFunding).mockRejectedValueOnce(new Error('Transaction not found'));
    const invalidConfirmation = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/funding-intents/${intentId}/confirm`,
      headers: auth(owner),
      payload: { txHash: txHash() },
    });
    expect(invalidConfirmation.statusCode).toBe(422);

    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/funding-intents/${intentId}/confirm`,
      headers: auth(owner),
      payload: { txHash: txHash() },
    });
    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.json().batch.status).toBe('ACTIVE');

    const claimOpen = await app.inject({
      method: 'POST',
      url: `/api/payroll/claim/${claimToken}`,
      payload: {},
    });
    expect(claimOpen.statusCode).toBe(200);
    expect(claimOpen.json().amountUsdc).toBe('100');

    vi.mocked(verifyPayrollClaim).mockRejectedValueOnce(new Error('Transaction not found'));
    const invalidClaim = await app.inject({
      method: 'POST',
      url: `/api/payroll/claim/${claimToken}/complete`,
      payload: { txHash: txHash() },
    });
    expect(invalidClaim.statusCode).toBe(422);

    const claimComplete = await app.inject({
      method: 'POST',
      url: `/api/payroll/claim/${claimToken}/complete`,
      payload: { txHash: txHash() },
    });
    expect(claimComplete.statusCode).toBe(200);

    const claimReplay = await app.inject({
      method: 'POST',
      url: `/api/payroll/claim/${claimToken}/complete`,
      payload: { txHash: txHash() },
    });
    expect(claimReplay.statusCode).toBe(409);

    const reconRes = await app.inject({
      method: 'GET',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/reconciliation`,
      headers: auth(owner),
    });
    expect(reconRes.statusCode).toBe(200);
    expect(reconRes.json().liabilities.claimedRows).toBe(1);

    const event = {
      txHash: txHash(),
      eventIndex: 0,
      ledgerSequence: 100,
      type: 'CLAIM',
      commitmentHex,
      amountStroops: '1000000000',
    };
    const ingest1 = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/ledger-events`,
      headers: auth(owner),
      payload: { events: [event] },
    });
    expect(ingest1.statusCode).toBe(200);
    expect(ingest1.json().ingested).toBe(1);
    const ingest2 = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/batches/${batchId}/ledger-events`,
      headers: auth(owner),
      payload: { events: [event] },
    });
    expect(ingest2.json().ingested).toBe(0);
    expect(ingest2.json().duplicates).toBe(1);

    const scheduleRes = await app.inject({
      method: 'POST',
      url: `/api/organizations/${orgId}/payroll/schedules`,
      headers: auth(owner),
      payload: {
        label: 'Monthly run',
        cadence: 'MONTHLY',
        tokenContract: CONTRACT,
        auditorPublicKey: auditor.publicKeyHex,
        firstRunAt: new Date(Date.now() - 60_000).toISOString(),
        rows: [{ employeeRef: employeeEmail, amount: '50.00' }],
      },
    });
    expect(scheduleRes.statusCode).toBe(201);

    const firstRun = await runDuePayrollSchedules(pool, { dataKey: process.env.PAYROLL_DATA_KEY, now: new Date() });
    expect(firstRun.created.length).toBeGreaterThanOrEqual(1);
    const secondRun = await runDuePayrollSchedules(pool, { dataKey: process.env.PAYROLL_DATA_KEY, now: new Date() });
    expect(secondRun.created.length).toBe(0);

    const employee = await signIn(employeeEmail).catch(() => null);
    if (employee) {
      const claims = await app.inject({ method: 'GET', url: '/api/employee/claims', headers: auth(employee) });
      expect(claims.statusCode).toBe(200);
    }
  });
});
