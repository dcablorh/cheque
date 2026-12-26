import pg from 'pg';

export const SCHEMA_SQL = `
-- Enable UUID and pgcrypto extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE,
  name VARCHAR(255),
  pin_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_contact_check CHECK (email IS NOT NULL)
);

-- 2. Cheques
CREATE TABLE IF NOT EXISTS cheques (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  public_code VARCHAR(20) NOT NULL UNIQUE,
  claim_token_hash VARCHAR(64) NOT NULL UNIQUE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  payee_name VARCHAR(255) NOT NULL,
  payee_contact_type VARCHAR(10) CHECK (payee_contact_type IN ('PHONE', 'EMAIL')),
  payee_contact VARCHAR(255), -- E.164 phone or lowercase email
  face_amount_minor BIGINT NOT NULL CHECK (face_amount_minor > 0),
  fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
  note VARCHAR(80),
  state VARCHAR(32) NOT NULL CHECK (
    state IN (
      'DRAFT', 'PENDING_FUNDING', 'ACTIVE', 'CLAIMING', 'AUTHORIZED',
      'SETTLING', 'SETTLED', 'CANCELLED', 'EXPIRED', 'REFUNDING',
      'REFUNDED', 'REFUND_REVIEW'
    )
  ),
  expires_at TIMESTAMPTZ NOT NULL,
  quote_id VARCHAR(128),
  usdc_amount_stroops BIGINT CHECK (usdc_amount_stroops IS NULL OR usdc_amount_stroops > 0),
  fx_rate NUMERIC(18, 6),
  version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cheques_state ON cheques(state);
CREATE INDEX IF NOT EXISTS idx_cheques_sender_id ON cheques(sender_id);
CREATE INDEX IF NOT EXISTS idx_cheques_payee_contact ON cheques(payee_contact_type, payee_contact);

-- 3. Fundings
CREATE TABLE IF NOT EXISTS fundings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  method VARCHAR(20) NOT NULL CHECK (method IN ('MOMO', 'USDC')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  provider_ref VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fundings_cheque_id ON fundings(cheque_id);

-- 4. Claim Sessions
CREATE TABLE IF NOT EXISTS claim_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  otp_hash VARCHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INT NOT NULL DEFAULT 5,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  device_fp VARCHAR(255),
  session_token VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_claim_sessions_cheque_id ON claim_sessions(cheque_id);

-- 5. Destinations
CREATE TABLE IF NOT EXISTS destinations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('MOMO', 'USDC', 'BANK')),
  network VARCHAR(20),
  account_ref VARCHAR(255) NOT NULL,
  account_name VARCHAR(255),
  verified_name_match BOOLEAN NOT NULL DEFAULT FALSE,
  memo VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_destinations_cheque_id ON destinations(cheque_id);

-- 6. Payouts (with Partial Unique Index constraint)
CREATE TABLE IF NOT EXISTS payouts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  destination_id UUID NOT NULL REFERENCES destinations(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'SENT', 'CONFIRMED', 'FAILED')),
  provider_ref VARCHAR(255),
  idempotency_key VARCHAR(255) NOT NULL UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Constraint: partial unique index payouts(cheque_id) WHERE status IN ('PENDING','SENT','CONFIRMED')
CREATE UNIQUE INDEX IF NOT EXISTS idx_payouts_active_cheque
  ON payouts(cheque_id)
  WHERE status IN ('PENDING', 'SENT', 'CONFIRMED');

-- 7. Refunds
CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  method VARCHAR(20) NOT NULL CHECK (method IN ('MOMO', 'USDC')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'REVIEW')),
  provider_ref VARCHAR(255),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refunds_cheque_id ON refunds(cheque_id);

-- 8. Ledger Entries (Double-Entry Ledger with Amount Checks)
CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tx_id UUID NOT NULL,
  account VARCHAR(64) NOT NULL CHECK (
    account IN (
      'sender_funds', 'cheque_escrow_onchain', 'payout_pending',
      'settled', 'fees', 'fx_buffer', 'refunds_pending'
    )
  ),
  debit_minor BIGINT NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor BIGINT NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  cheque_id UUID REFERENCES cheques(id) ON DELETE SET NULL,
  currency VARCHAR(10) NOT NULL CHECK (currency IN ('GHS', 'USDC')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT check_debit_or_credit CHECK (
    (debit_minor > 0 AND credit_minor = 0) OR
    (credit_minor > 0 AND debit_minor = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx_id ON ledger_entries(tx_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON ledger_entries(account);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_cheque_id ON ledger_entries(cheque_id);

-- 9. Events (Audit Trail)
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID REFERENCES cheques(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  from_state VARCHAR(32),
  to_state VARCHAR(32),
  actor VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_cheque_id ON events(cheque_id);
CREATE INDEX IF NOT EXISTS idx_events_event_type ON events(event_type);

-- 10. Outbox
CREATE TABLE IF NOT EXISTS outbox (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  topic VARCHAR(128) NOT NULL,
  aggregate_type VARCHAR(64) NOT NULL,
  aggregate_id VARCHAR(255) NOT NULL,
  payload JSONB NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD_LETTER')
  ),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  backoff_ms INT NOT NULL DEFAULT 1000,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by VARCHAR(255),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox(status, next_run_at)
  WHERE status IN ('PENDING', 'FAILED');

-- 12. Idempotency Keys
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key VARCHAR(255) PRIMARY KEY,
  scope VARCHAR(64) NOT NULL,
  request_hash VARCHAR(64),
  response_code INT,
  response_body JSONB,
  status VARCHAR(32) NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- 13. Chain Txs
CREATE TABLE IF NOT EXISTS chain_txs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  cheque_id UUID REFERENCES cheques(id) ON DELETE CASCADE,
  operation VARCHAR(32) NOT NULL,
  tx_hash VARCHAR(64) NOT NULL UNIQUE,
  signed_xdr TEXT NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('SUBMITTED', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  ledger BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chain_txs_cheque_id ON chain_txs(cheque_id);

-- Recipient contact is no longer collected: the claim link is the key.
ALTER TABLE cheques ALTER COLUMN payee_contact_type DROP NOT NULL;
ALTER TABLE cheques ALTER COLUMN payee_contact DROP NOT NULL;

-- 9. Multi-corridor upgrade (idempotent). Existing rows become Ghana/GHS cheques.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'cheques' AND column_name = 'face_amount_ghs_minor'
  ) THEN
    ALTER TABLE cheques RENAME COLUMN face_amount_ghs_minor TO face_amount_minor;
  END IF;
END $$;

ALTER TABLE cheques ADD COLUMN IF NOT EXISTS signature TEXT;
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS funder_address VARCHAR(56);
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS corridor VARCHAR(2) NOT NULL DEFAULT 'GH';
ALTER TABLE cheques DROP CONSTRAINT IF EXISTS cheques_corridor_check;
ALTER TABLE cheques ADD CONSTRAINT cheques_corridor_check CHECK (corridor IN ('GH', 'NG', 'US', 'KE', 'GB', 'PH'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
-- Email-only accounts: the legacy phone column is dropped and the contact check now requires an email.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_contact_check;
ALTER TABLE users DROP COLUMN IF EXISTS phone_e164;
-- webhook_events was only used by the removed WhatsApp/SMS webhook receivers
DROP TABLE IF EXISTS webhook_events;
-- NOT VALID: keep legacy rows that predate email login (they have no email),
-- while enforcing the requirement on every new or updated row.
ALTER TABLE users ADD CONSTRAINT users_contact_check CHECK (email IS NOT NULL) NOT VALID;

ALTER TABLE cheques ADD COLUMN IF NOT EXISTS payroll_id UUID;
CREATE TABLE IF NOT EXISTS agent_approvals (
  cheque_id UUID PRIMARY KEY REFERENCES cheques(id),
  owner_id UUID NOT NULL REFERENCES users(id),
  unsigned_xdr TEXT NOT NULL,
  signed_xdr TEXT,
  tx_hash TEXT,
  invoice_hash TEXT NOT NULL,
  token_hash TEXT UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  release_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  locked_until TIMESTAMPTZ,
  UNIQUE(owner_id, invoice_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_recipient_once
  ON cheques (sender_id, payroll_id, lower(payee_contact)) WHERE payroll_id IS NOT NULL;

ALTER TABLE cheques ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'GHS';
ALTER TABLE cheques DROP CONSTRAINT IF EXISTS cheques_currency_check;
ALTER TABLE cheques ADD CONSTRAINT cheques_currency_check CHECK (currency IN ('GHS', 'NGN', 'USD', 'KES', 'GBP', 'PHP'));

ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_currency_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_currency_check
  CHECK (currency IN ('GHS', 'NGN', 'USD', 'KES', 'GBP', 'PHP', 'USDC'));

-- Session tokens are now stored as SHA-256 hex (64 chars). Expire any leftover plaintext values.
UPDATE claim_sessions
   SET expires_at = LEAST(expires_at, NOW()),
       session_token = NULL
 WHERE session_token IS NOT NULL
   AND session_token !~ '^[0-9a-f]{64}$';

-- Cross-chain USDC claims (Stellar escrow -> Stellar / Base / Solana via CCTP).
ALTER TABLE destinations ADD COLUMN IF NOT EXISTS chain VARCHAR(16) NOT NULL DEFAULT 'stellar';
ALTER TABLE destinations DROP CONSTRAINT IF EXISTS destinations_chain_check;
ALTER TABLE destinations ADD CONSTRAINT destinations_chain_check
  CHECK (chain IN ('stellar', 'base', 'solana'));

ALTER TABLE payouts ADD COLUMN IF NOT EXISTS dest_chain VARCHAR(16);
ALTER TABLE payouts DROP CONSTRAINT IF EXISTS payouts_dest_chain_check;
ALTER TABLE payouts ADD CONSTRAINT payouts_dest_chain_check
  CHECK (dest_chain IS NULL OR dest_chain IN ('stellar', 'base', 'solana'));
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS fee_quote_minor BIGINT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS net_amount_minor BIGINT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_max_fee_minor BIGINT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_burn_tx VARCHAR(128);
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS iris_message JSONB;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_forward_tx VARCHAR(128);

-- Admin dashboard accounts (multi-admin) and their audit trail
CREATE TABLE IF NOT EXISTS admin_users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  identifier VARCHAR(254) NOT NULL,
  name VARCHAR(120) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('super_admin', 'admin', 'viewer')),
  password_hash TEXT,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  session_epoch INT NOT NULL DEFAULT 0,
  invite_token_hash VARCHAR(64),
  invite_expires_at TIMESTAMPTZ,
  invite_sent_at TIMESTAMPTZ,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_by VARCHAR(254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS invite_sent_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_identifier ON admin_users (LOWER(identifier));
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_invite ON admin_users (invite_token_hash) WHERE invite_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  actor_label VARCHAR(254) NOT NULL,
  action VARCHAR(48) NOT NULL,
  target_id UUID,
  target_label VARCHAR(254),
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log (created_at DESC);

-- Platform fee collected from the sender's wallet (paid to the treasury account by the contract, in
-- the same transaction as the escrow deposit). NULL fee_usdc_stroops = no fee is charged on this cheque.
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS fee_usdc_stroops BIGINT CHECK (fee_usdc_stroops IS NULL OR fee_usdc_stroops > 0);
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS fee_treasury VARCHAR(56);
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS fee_tx_hash VARCHAR(64);
ALTER TABLE cheques ADD COLUMN IF NOT EXISTS fee_paid_at TIMESTAMPTZ;

-- Giveaways: one pot funded by an admin's wallet, claimed in equal shares through a public link.
CREATE TABLE IF NOT EXISTS giveaways (
  id UUID PRIMARY KEY,
  slug VARCHAR(32) NOT NULL UNIQUE,
  message VARCHAR(280),
  share_stroops BIGINT NOT NULL CHECK (share_stroops > 0),
  slots INT NOT NULL CHECK (slots > 0),
  fee_stroops BIGINT NOT NULL DEFAULT 0,
  fee_treasury VARCHAR(56),
  funder_address VARCHAR(56) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'PENDING_FUNDING' CHECK (state IN ('PENDING_FUNDING', 'ACTIVE', 'CLOSED')),
  create_tx_hash VARCHAR(64),
  close_tx_hash VARCHAR(64),
  created_by VARCHAR(254) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS giveaway_claims (
  id UUID PRIMARY KEY,
  giveaway_id UUID NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE,
  email_hash VARCHAR(64) NOT NULL,
  device_hash VARCHAR(64) NOT NULL,
  chain VARCHAR(16) NOT NULL CHECK (chain IN ('stellar', 'base', 'solana')),
  address VARCHAR(255) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'BURNING', 'FORWARDING', 'PAID', 'FAILED')),
  stellar_tx VARCHAR(128),
  burn_tx VARCHAR(128),
  forward_tx VARCHAR(128),
  cctp_fee_micro BIGINT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One claim per verified email, per phone and per payout wallet. A failed claim frees its place.
CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_claim_email ON giveaway_claims (giveaway_id, email_hash) WHERE status <> 'FAILED';
CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_claim_device ON giveaway_claims (giveaway_id, device_hash) WHERE status <> 'FAILED';
CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_claim_wallet ON giveaway_claims (giveaway_id, address) WHERE status <> 'FAILED';

CREATE TABLE IF NOT EXISTS giveaway_sessions (
  token_hash VARCHAR(64) PRIMARY KEY,
  giveaway_id UUID NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE,
  email_hash VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- A cross-chain burn's hash is saved before it is sent, so a retry can check it instead of burning twice.
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_pending_tx VARCHAR(64);
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_pending_expires BIGINT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS cctp_pending_at BIGINT;
ALTER TABLE giveaway_claims ADD COLUMN IF NOT EXISTS pending_tx VARCHAR(64);
ALTER TABLE giveaway_claims ADD COLUMN IF NOT EXISTS pending_expires BIGINT;
ALTER TABLE giveaway_claims ADD COLUMN IF NOT EXISTS pending_at BIGINT;

-- Confidential payroll -------------------------------------------------------------

CREATE TABLE IF NOT EXISTS payroll_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_id_hex VARCHAR(64) NOT NULL UNIQUE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  label VARCHAR(120) NOT NULL,
  token_contract VARCHAR(56) NOT NULL,
  vault_contract VARCHAR(56),
  auditor_public_key VARCHAR(64) NOT NULL,
  total_stroops BIGINT NOT NULL CHECK (total_stroops > 0),
  row_count INT NOT NULL CHECK (row_count > 0),
  commitment_root VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'CLOSED', 'EXPIRED')),
  fund_tx_hash VARCHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payroll_batches_sender ON payroll_batches(sender_id);

CREATE TABLE IF NOT EXISTS payroll_rows (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_id UUID NOT NULL REFERENCES payroll_batches(id) ON DELETE CASCADE,
  row_index INT NOT NULL,
  commitment_hex VARCHAR(64) NOT NULL,
  nullifier_hex VARCHAR(64) NOT NULL,
  claim_token_hash VARCHAR(64) NOT NULL UNIQUE,
  claim_envelope TEXT NOT NULL,
  auditor_envelope JSONB NOT NULL,
  claimed BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_at TIMESTAMPTZ,
  claim_tx_hash VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (batch_id, row_index),
  UNIQUE (batch_id, commitment_hex)
);

CREATE INDEX IF NOT EXISTS idx_payroll_rows_batch ON payroll_rows(batch_id);

CREATE TABLE IF NOT EXISTS payroll_claims (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  row_id UUID NOT NULL REFERENCES payroll_rows(id) ON DELETE CASCADE,
  nullifier_hex VARCHAR(64) NOT NULL,
  tx_hash VARCHAR(64),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_claims_nullifier ON payroll_claims(nullifier_hex);

-- Enterprise organizations and roles (additive) ------------------------------------

CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  network VARCHAR(16) NOT NULL DEFAULT 'TESTNET' CHECK (network IN ('TESTNET', 'PUBLIC', 'FUTURENET', 'LOCAL')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organization_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'FINANCE', 'APPROVER', 'AUDITOR', 'EMPLOYEE')),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_user ON organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_org_members_org ON organization_members(org_id);

CREATE TABLE IF NOT EXISTS organization_invitations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'FINANCE', 'APPROVER', 'AUDITOR', 'EMPLOYEE')),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_org ON organization_invitations(org_id);

CREATE TABLE IF NOT EXISTS organization_policies (
  org_id UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  approval_threshold_stroops BIGINT NOT NULL DEFAULT 0 CHECK (approval_threshold_stroops >= 0),
  approvers_required INT NOT NULL DEFAULT 1 CHECK (approvers_required BETWEEN 1 AND 5),
  self_approval_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  claim_expiry_days INT NOT NULL DEFAULT 14 CHECK (claim_expiry_days BETWEEN 1 AND 90),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  entity_type VARCHAR(40),
  entity_id VARCHAR(80),
  outcome VARCHAR(16) NOT NULL DEFAULT 'OK' CHECK (outcome IN ('OK', 'DENIED', 'ERROR')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_org_created ON audit_events(org_id, created_at DESC);

-- Backfill one personal workspace for every user that has none yet (idempotent).
INSERT INTO organizations (name, slug, created_by)
SELECT COALESCE(NULLIF(TRIM(u.name), ''), u.email), 'personal-' || REPLACE(u.id::text, '-', ''), u.id
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = u.id)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO organization_members (org_id, user_id, role, status)
SELECT o.id, o.created_by, 'OWNER', 'ACTIVE'
FROM organizations o
WHERE o.slug LIKE 'personal-%'
  AND o.created_by IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM organization_members m WHERE m.org_id = o.id AND m.user_id = o.created_by
  )
ON CONFLICT (org_id, user_id) DO NOTHING;

INSERT INTO organization_policies (org_id)
SELECT o.id FROM organizations o
ON CONFLICT (org_id) DO NOTHING;

-- Enterprise payroll extensions (additive) -----------------------------------------

ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS batch_hash VARCHAR(64);
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE payroll_batches ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll_batches ALTER COLUMN status TYPE VARCHAR(24);
ALTER TABLE payroll_batches DROP CONSTRAINT IF EXISTS payroll_batches_status_check;
ALTER TABLE payroll_batches ADD CONSTRAINT payroll_batches_status_check CHECK (
  status IN ('DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'ACTIVE', 'CLOSED', 'EXPIRED', 'CANCELLED')
);
CREATE INDEX IF NOT EXISTS idx_payroll_batches_org ON payroll_batches(organization_id);

CREATE TABLE IF NOT EXISTS payroll_approvals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_id UUID NOT NULL REFERENCES payroll_batches(id) ON DELETE CASCADE,
  approver_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INT NOT NULL,
  batch_hash VARCHAR(64) NOT NULL,
  decision VARCHAR(16) NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (batch_id, approver_user_id, version)
);

CREATE INDEX IF NOT EXISTS idx_payroll_approvals_batch ON payroll_approvals(batch_id);

CREATE TABLE IF NOT EXISTS payroll_funding_intents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES payroll_batches(id) ON DELETE CASCADE,
  amount_stroops BIGINT NOT NULL CHECK (amount_stroops > 0),
  asset_contract VARCHAR(56) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PREPARED' CHECK (status IN ('PREPARED', 'SUBMITTED', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  tx_hash VARCHAR(64),
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_funding_intents_batch ON payroll_funding_intents(batch_id);

CREATE TABLE IF NOT EXISTS recipients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  external_id_hash VARCHAR(64) NOT NULL,
  sealed_name TEXT NOT NULL,
  sealed_destination TEXT NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  default_amount_stroops BIGINT,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, external_id_hash)
);

CREATE INDEX IF NOT EXISTS idx_recipients_org ON recipients(organization_id);

CREATE TABLE IF NOT EXISTS payroll_ledger_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES payroll_batches(id) ON DELETE CASCADE,
  network VARCHAR(16) NOT NULL DEFAULT 'TESTNET',
  tx_hash VARCHAR(64) NOT NULL,
  event_index INT NOT NULL CHECK (event_index >= 0),
  ledger_sequence BIGINT NOT NULL CHECK (ledger_sequence > 0),
  event_type VARCHAR(16) NOT NULL CHECK (event_type IN ('FUND', 'CLAIM', 'REFUND')),
  commitment_hex VARCHAR(64),
  amount_stroops BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (network, tx_hash, event_index)
);

CREATE INDEX IF NOT EXISTS idx_payroll_ledger_events_batch ON payroll_ledger_events(batch_id, ledger_sequence);

CREATE TABLE IF NOT EXISTS payroll_indexer_cursors (
  batch_id UUID PRIMARY KEY REFERENCES payroll_batches(id) ON DELETE CASCADE,
  last_ledger BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE payroll_rows ADD COLUMN IF NOT EXISTS claim_token_sealed TEXT;

CREATE TABLE IF NOT EXISTS payroll_schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label VARCHAR(120) NOT NULL,
  token_contract VARCHAR(56) NOT NULL,
  vault_contract VARCHAR(56),
  auditor_public_key VARCHAR(64) NOT NULL,
  cadence VARCHAR(16) NOT NULL CHECK (cadence IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  cutoff_days INT NOT NULL DEFAULT 2 CHECK (cutoff_days BETWEEN 0 AND 30),
  claim_expiry_days INT NOT NULL DEFAULT 7 CHECK (claim_expiry_days BETWEEN 1 AND 90),
  sealed_template TEXT NOT NULL,
  next_run_at TIMESTAMPTZ NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payroll_schedules_due ON payroll_schedules(active, next_run_at);

CREATE TABLE IF NOT EXISTS payroll_schedule_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  schedule_id UUID NOT NULL REFERENCES payroll_schedules(id) ON DELETE CASCADE,
  period_key VARCHAR(24) NOT NULL,
  batch_id UUID REFERENCES payroll_batches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, period_key)
);
`;


const MIGRATION_LOCK_TIMEOUT = '3s';
const MIGRATION_LOCK_RETRIES = 12;
const MIGRATION_LOCK_RETRY_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runMigrations(clientOrPool: pg.Pool | pg.PoolClient): Promise<void> {
  // The schema runs as one implicit transaction that holds strong locks from
  // its first statement onward. If another connection (e.g. an outbox handler
  // mid-flight) holds a lock this script needs while waiting on a lock we
  // already took, Postgres cannot detect the cycle and both hang forever.
  // Fail fast on lock waits and retry instead: aborting releases our locks,
  // unblocks the other party, and the next attempt succeeds.
  const canCheckout = typeof (clientOrPool as pg.Pool).connect === 'function';
  const client: pg.Pool | pg.PoolClient = canCheckout
    ? await (clientOrPool as pg.Pool).connect()
    : clientOrPool;
  try {
    await client.query(`SET lock_timeout = '${MIGRATION_LOCK_TIMEOUT}'`);
    for (let attempt = 1; ; attempt++) {
      try {
        await client.query(SCHEMA_SQL);
        return;
      } catch (err) {
        const code = (err as { code?: string }).code;
        const retryable = code === '55P03' || code === '40001' || code === '40P01';
        if (!retryable || attempt >= MIGRATION_LOCK_RETRIES || !canCheckout) {
          throw err;
        }
        await sleep(MIGRATION_LOCK_RETRY_DELAY_MS * attempt);
      }
    }
  } finally {
    // Never leak lock_timeout onto a pooled connection reused by the app.
    await client.query(`SET lock_timeout = '0'`).catch(() => {});
    if (canCheckout) (client as pg.PoolClient).release();
  }
}
