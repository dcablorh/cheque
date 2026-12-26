import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { deriveChequeIdHex } from '@cheque/chain';
import type { Cheque } from '@cheque/core';
import type { ChequeServiceDeps } from './cheque-service.js';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const validId = (id: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);

export function registerAgentApprovals(
  deps: ChequeServiceDeps,
  sender: (req: FastifyRequest, reply: FastifyReply) => string | null,
  load: (id: string) => Promise<Cheque | null>,
  activate: (cheque: Cheque) => Promise<void>,
) {
  const { app, pool, chainClient: chain, env } = deps;
  if (!chain || env.STELLAR_NETWORK !== 'TESTNET' || env.STELLAR_NETWORK_PASSPHRASE !== 'Test SDF Network ; September 2015') return;

  app.get('/agents', async (req, reply) => {
    const owner = sender(req, reply);
    if (!owner) return;
    const result = await pool.query(
      `SELECT cheque_id AS id, c.payee_name AS name, a.status, a.release_at, a.expires_at, c.note
       FROM agent_approvals a JOIN cheques c ON a.cheque_id=c.id
       WHERE owner_id=$1 AND a.status IN ('DRAFT','ARMED','WAITING','SUBMITTING') AND a.expires_at>now()
       ORDER BY a.expires_at DESC`, [owner]);
    return { approvals: result.rows };
  });

  app.post<{Params: {id: string}; Body: {signedXdr?: string}}>('/agents/:id/approve', async (req, reply) => {
    const owner = sender(req, reply);
    if (!owner) return;
    const id = req.params.id;
    const signed = req.body?.signedXdr;
    if (!validId(id) || typeof signed !== 'string') return reply.badRequest('Invalid approval.');
    const draft = await pool.query(
      `SELECT unsigned_xdr, funder_address FROM agent_approvals a JOIN cheques c ON a.cheque_id=c.id
       WHERE cheque_id=$1 AND owner_id=$2 AND status='DRAFT' AND c.state='PENDING_FUNDING'`, [id, owner]);
    if (!draft.rowCount) return reply.conflict('Approval unavailable.');
    const row = draft.rows[0];
    let hash: string;
    try { hash = chain.verifyDelegation(row.unsigned_xdr, signed, row.funder_address); }
    catch { return reply.badRequest('Invalid signature or changed payment.'); }
    const token = randomBytes(32).toString('hex');
    const saved = await pool.query(
      `UPDATE agent_approvals SET signed_xdr=$2, tx_hash=$3, token_hash=$4, status='ARMED'
       WHERE cheque_id=$1 AND status='DRAFT' AND unsigned_xdr=$5 AND expires_at>now()+interval '16 minutes'`,
      [id, signed, hash, digest(token), row.unsigned_xdr]);
    if (!saved.rowCount) return reply.conflict('Approval expired or already used.');
    return { token };
  });

  app.post<{Params: {id: string}}>('/agents/:id/veto', async (req, reply) => {
    const owner = sender(req, reply);
    if (!owner) return;
    if (!validId(req.params.id)) return reply.badRequest('Invalid cheque.');
    const result = await pool.query(
      `UPDATE agent_approvals SET status='VETOED', signed_xdr=NULL, token_hash=NULL
       WHERE owner_id=$1 AND cheque_id=$2 AND status IN ('ARMED','WAITING','DRAFT')`, [owner, req.params.id]);
    if (!result.rowCount) return reply.conflict('Approval has already been released or revoked.');
    return { status: 'VETOED' };
  });

  // The external agent retries the same request until release. Only the server sees the signed transaction.
  app.post<{Body: {invoiceHash?: string}}>('/agents/release', async (req, reply) => {
    const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const invoice = req.body?.invoiceHash;
    if (!token || typeof invoice !== 'string' || !/^[a-f0-9]{64}$/.test(invoice)) return reply.unauthorized();
    const args = [digest(token), invoice];
    await pool.query(
      `UPDATE agent_approvals SET status='WAITING', release_at=now()+interval '15 minutes'
       WHERE token_hash=$1 AND invoice_hash=$2 AND status='ARMED' AND expires_at>now()+interval '16 minutes'`, args);
    const locked = await pool.query(
      `UPDATE agent_approvals SET status='SUBMITTING', locked_until=now()+interval '2 minutes'
       WHERE token_hash=$1 AND invoice_hash=$2 AND release_at<=now() AND expires_at>now()
       AND (status='WAITING' OR (status='SUBMITTING' AND locked_until<now()))
       RETURNING cheque_id, signed_xdr, tx_hash`, args);
    if (!locked.rowCount) {
      const current = await pool.query(
        'SELECT status, release_at, tx_hash, expires_at FROM agent_approvals WHERE token_hash=$1 AND invoice_hash=$2', args);
      const row = current.rows[0];
      if (!row) return reply.unauthorized();
      if (row.status === 'SENT') return { status: 'SENT', txHash: row.tx_hash };
      if (row.status === 'ARMED' || row.expires_at <= new Date()) return reply.conflict('Approval expired.');
      return reply.code(202).send({ status: row.status, releaseAt: row.release_at });
    }
    const job = locked.rows[0];
    const cheque = await load(job.cheque_id);
    if (!cheque?.funderAddress || !['PENDING_FUNDING','ACTIVE'].includes(cheque.state)) return reply.conflict('Cheque unavailable.');
    try {
      const onChain = async () => {
        const record = await chain.getCheque(deriveChequeIdHex(cheque.id));
        return record.funder === cheque.funderAddress && BigInt(record.amount) === BigInt(cheque.usdcAmountStroops!);
      };
      if (!(await onChain().catch(() => false))) {
        const result = await chain.submitSignedTransaction(job.signed_xdr, { source: cheque.funderAddress, functionName: 'create_cheque' });
        if (result.txHash !== job.tx_hash || !(await onChain())) throw new Error('Unconfirmed payment');
      }
      await pool.query('UPDATE cheques SET fee_tx_hash=$2, fee_paid_at=now() WHERE id=$1 AND fee_usdc_stroops>0', [cheque.id, job.tx_hash]);
      await activate(cheque);
      await pool.query("UPDATE agent_approvals SET status='SENT', signed_xdr=NULL WHERE cheque_id=$1", [cheque.id]);
      return { status: 'SENT', txHash: job.tx_hash };
    } catch {
      return reply.code(503).send({ message: 'Retry this same approval after two minutes.' });
    }
  });
}
