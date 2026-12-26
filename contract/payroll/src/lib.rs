#![no_std]
//! Confidential payroll vault.
//!
//! An employer funds a batch with its public total. Each employee row is stored only as
//! a 32-byte commitment:
//!
//!   commitment = sha256("sencheq:payroll:v1:commitment" || batch_id || employee_ref_hash
//!                       || amount_be16 || blinding)
//!
//! Claiming reveals the preimage to the contract, which checks the commitment and pays the
//! amount once. A nullifier derived from the commitment prevents a second claim.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Bytes,
    BytesN, Env, Symbol, Vec,
};

const LEDGERS_PER_DAY: u32 = 17_280;
const TTL_THRESHOLD: u32 = LEDGERS_PER_DAY * 14;
const TTL_EXTEND_TO: u32 = LEDGERS_PER_DAY * 35;
const MAX_ROWS: u32 = 500;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    BatchExists = 3,
    BatchNotFound = 4,
    InvalidBatch = 5,
    InvalidAmount = 6,
    TooManyRows = 7,
    CommitmentMismatch = 8,
    AlreadyClaimed = 9,
    BatchExpired = 10,
    BatchClosed = 11,
    BatchNotExpired = 12,
    InsufficientVault = 13,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Batch {
    pub funder: Address,
    pub refund_to: Address,
    pub total: i128,
    pub claimed_total: i128,
    pub row_count: u32,
    pub expires_at: u64,
    pub closed: bool,
}

#[contracttype]
pub enum DataKey {
    Token,
    Batch(BytesN<32>),
    /// Present when a commitment belongs to a batch.
    Commit(BytesN<32>, BytesN<32>),
    /// Present once a nullifier has been claimed.
    Claimed(BytesN<32>, BytesN<32>),
}

fn append(env: &Env, buf: &mut Bytes, bytes: &[u8]) {
    buf.append(&Bytes::from_slice(env, bytes));
}

fn commitment_hash(
    env: &Env,
    batch_id: &BytesN<32>,
    employee_ref_hash: &BytesN<32>,
    amount: i128,
    blinding: &BytesN<32>,
) -> BytesN<32> {
    let mut buf = Bytes::from_slice(env, b"sencheq:payroll:v1:commitment");
    append(env, &mut buf, &batch_id.to_array());
    append(env, &mut buf, &employee_ref_hash.to_array());
    append(env, &mut buf, &amount.to_be_bytes());
    append(env, &mut buf, &blinding.to_array());
    env.crypto().sha256(&buf).into()
}

fn nullifier_hash(env: &Env, commitment: &BytesN<32>) -> BytesN<32> {
    let mut buf = Bytes::from_slice(env, b"sencheq:payroll:v1:nullifier");
    append(env, &mut buf, &commitment.to_array());
    env.crypto().sha256(&buf).into()
}

fn load_batch(env: &Env, batch_id: &BytesN<32>) -> Result<Batch, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Batch(batch_id.clone()))
        .ok_or(Error::BatchNotFound)
}

fn save_batch(env: &Env, batch_id: &BytesN<32>, batch: &Batch) {
    let key = DataKey::Batch(batch_id.clone());
    env.storage().persistent().set(&key, batch);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn token_client<'a>(env: &'a Env) -> Result<token::Client<'a>, Error> {
    let token_addr: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .ok_or(Error::NotInitialized)?;
    Ok(token::Client::new(env, &token_addr))
}

#[contract]
pub struct PayrollVault;

#[contractimpl]
impl PayrollVault {
    pub fn init(env: Env, token: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Token) {
            return Err(Error::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// Funds a payroll batch with its public total and publishes the salary commitments.
    pub fn create_batch(
        env: Env,
        funder: Address,
        batch_id: BytesN<32>,
        refund_to: Address,
        commitments: Vec<BytesN<32>>,
        total: i128,
        expires_at: u64,
    ) -> Result<(), Error> {
        funder.require_auth();
        if total <= 0 {
            return Err(Error::InvalidAmount);
        }
        let row_count = commitments.len();
        if row_count == 0 {
            return Err(Error::InvalidBatch);
        }
        if row_count > MAX_ROWS {
            return Err(Error::TooManyRows);
        }
        if expires_at <= env.ledger().timestamp() {
            return Err(Error::InvalidBatch);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Batch(batch_id.clone()))
        {
            return Err(Error::BatchExists);
        }

        for commitment in commitments.iter() {
            let key = DataKey::Commit(batch_id.clone(), commitment.clone());
            if env.storage().persistent().has(&key) {
                return Err(Error::InvalidBatch);
            }
            env.storage().persistent().set(&key, &true);
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }

        let batch = Batch {
            funder: funder.clone(),
            refund_to,
            total,
            claimed_total: 0,
            row_count,
            expires_at,
            closed: false,
        };
        save_batch(&env, &batch_id, &batch);

        token_client(&env)?.transfer(&funder, &env.current_contract_address(), &total);

        env.events()
            .publish((symbol_short!("batch_new"), batch_id), (total, row_count, expires_at));
        Ok(())
    }

    /// Claims one salary commitment. The recipient authorises the payout.
    pub fn claim(
        env: Env,
        batch_id: BytesN<32>,
        employee_ref_hash: BytesN<32>,
        amount: i128,
        blinding: BytesN<32>,
        to: Address,
    ) -> Result<BytesN<32>, Error> {
        to.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }

        let mut batch = load_batch(&env, &batch_id)?;
        if batch.closed {
            return Err(Error::BatchClosed);
        }
        if env.ledger().timestamp() > batch.expires_at {
            return Err(Error::BatchExpired);
        }

        let commitment = commitment_hash(&env, &batch_id, &employee_ref_hash, amount, &blinding);
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Commit(batch_id.clone(), commitment.clone()))
        {
            return Err(Error::CommitmentMismatch);
        }

        let nullifier = nullifier_hash(&env, &commitment);
        let claimed_key = DataKey::Claimed(batch_id.clone(), nullifier.clone());
        if env.storage().persistent().has(&claimed_key) {
            return Err(Error::AlreadyClaimed);
        }
        if batch.claimed_total + amount > batch.total {
            return Err(Error::InsufficientVault);
        }

        env.storage().persistent().set(&claimed_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&claimed_key, TTL_THRESHOLD, TTL_EXTEND_TO);

        batch.claimed_total += amount;
        save_batch(&env, &batch_id, &batch);

        token_client(&env)?.transfer(&env.current_contract_address(), &to, &amount);

        env.events().publish(
            (symbol_short!("pay_claim"), batch_id, commitment.clone()),
            (amount, to, nullifier),
        );
        Ok(commitment)
    }

    /// Returns whatever is still unclaimed to the employer after the batch expires.
    pub fn refund(env: Env, batch_id: BytesN<32>, caller: Address) -> Result<i128, Error> {
        caller.require_auth();
        let mut batch = load_batch(&env, &batch_id)?;
        if caller != batch.funder && caller != batch.refund_to {
            return Err(Error::InvalidBatch);
        }
        if batch.closed {
            return Err(Error::BatchClosed);
        }
        if env.ledger().timestamp() <= batch.expires_at {
            return Err(Error::BatchNotExpired);
        }
        let remainder = batch.total - batch.claimed_total;
        batch.closed = true;
        save_batch(&env, &batch_id, &batch);
        if remainder > 0 {
            token_client(&env)?.transfer(
                &env.current_contract_address(),
                &batch.refund_to,
                &remainder,
            );
        }
        env.events()
            .publish((Symbol::new(&env, "pay_refund"), batch_id), remainder);
        Ok(remainder)
    }

    pub fn get_batch(env: Env, batch_id: BytesN<32>) -> Result<Batch, Error> {
        load_batch(&env, &batch_id)
    }

    pub fn commitment_of(
        env: Env,
        batch_id: BytesN<32>,
        employee_ref_hash: BytesN<32>,
        amount: i128,
        blinding: BytesN<32>,
    ) -> BytesN<32> {
        commitment_hash(&env, &batch_id, &employee_ref_hash, amount, &blinding)
    }

    pub fn has_claimed(env: Env, batch_id: BytesN<32>, commitment: BytesN<32>) -> bool {
        let nullifier = nullifier_hash(&env, &commitment);
        env.storage()
            .persistent()
            .has(&DataKey::Claimed(batch_id, nullifier))
    }

    pub fn token(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)
    }
}

#[cfg(test)]
mod test;
