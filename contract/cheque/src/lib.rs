#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
};

const LEDGERS_PER_DAY: u32 = 17_280; // ~5 seconds per ledger on Stellar
const TTL_THRESHOLD: u32 = LEDGERS_PER_DAY * 14; // 14 days
const TTL_EXTEND_TO: u32 = LEDGERS_PER_DAY * 35; // 35 days
/// Longest cheque life. Kept below TTL_EXTEND_TO so an active cheque's entry can never archive.
const MAX_EXPIRY_SECS: u64 = 30 * 24 * 60 * 60;
const BPS_DENOMINATOR: i128 = 10_000;
/// Hard ceiling on the platform fee (10%), so no admin can ever set a confiscatory rate.
const MAX_FEE_BPS: u32 = 1_000;
/// The fee is rounded to 6 decimals (10 stroops), the precision the app moves USDC in.
const FEE_UNIT: i128 = 10;
/// Most winners one giveaway can have.
const MAX_SLOTS: u32 = 10_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    ChequeAlreadyExists = 4,
    ChequeNotFound = 5,
    InvalidState = 6,
    ChequeExpired = 7,
    ChequeNotExpired = 8,
    AmountOutOfBounds = 9,
    LockExpired = 10,
    LockNotExpired = 11,
    DelayNotMet = 12,
    DelayPassed = 13,
    ContractPaused = 14,
    InvalidLockDuration = 15,
    NoPendingAdmin = 16,
    InvalidExpiry = 17,
    InvalidConfig = 18,
    InvalidFee = 19,
    InvalidRecipient = 20,
    GiveawayFull = 21,
    AlreadyClaimed = 22,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ChequeState {
    Active = 1,
    Locked = 2,
    Redeemed = 3,
    Cancelled = 4,
    Refunded = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LockInfo {
    pub to: Address,
    pub locked_at: u64,
    pub unlock_after: u64,
    pub executable_after: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cheque {
    pub funder: Address,
    pub refund_to: Address,
    pub amount: i128,
    pub expires_at: u64,
    pub state: ChequeState,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub min_amount: i128,
    pub max_amount: i128,
    pub max_lock_secs: u64,
    pub delay_threshold: i128,
    pub delay_secs: u64,
    pub paused: bool,
}

/// Platform fee, paid by the funder to `treasury` on top of the cheque amount.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeeConfig {
    pub treasury: Address,
    /// Basis points of the cheque amount (130 = 1.3%). 0 switches the fee off.
    pub bps: u32,
    /// Most the fee can be for one cheque, in token units. 0 means no cap.
    pub max_fee: i128,
}

/// One pot paid out in equal shares to up to `slots` different claimants.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Giveaway {
    pub funder: Address,
    pub refund_to: Address,
    pub share: i128,
    pub slots: u32,
    pub claimed: u32,
    pub expires_at: u64,
    /// Set once the unclaimed remainder has been returned.
    pub closed: bool,
}

#[contracttype]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Authority,
    Guardian,
    Token,
    Config,
    Cheque(BytesN<32>),
    // Lock lives in its own entry: nesting Option<LockInfo> inside `Cheque` breaks
    // soroban-sdk 22 testutils (no infallible ScVal conversion for user structs).
    Lock(BytesN<32>),
    Fee,
    Giveaway(BytesN<32>),
    /// Present once a claimant (an opaque hash chosen by the authority) has taken a share.
    GiveawayClaim(BytesN<32>, BytesN<32>),
}

/// Rejects configs that would brick the contract or make limits meaningless.
fn validate_config(config: &Config) -> Result<(), Error> {
    if config.min_amount <= 0
        || config.max_amount < config.min_amount
        || config.max_lock_secs == 0
        || config.delay_threshold < 0
        || config.delay_secs >= config.max_lock_secs
    {
        return Err(Error::InvalidConfig);
    }
    Ok(())
}

fn validate_fee(fee: &FeeConfig) -> Result<(), Error> {
    if fee.bps > MAX_FEE_BPS || fee.max_fee < 0 {
        return Err(Error::InvalidFee);
    }
    Ok(())
}

/// `amount * bps / 10_000`, rounded half up to `FEE_UNIT` and held to `max_fee`; never zero while
/// a fee is switched on.
fn fee_for(amount: i128, fee: &FeeConfig) -> i128 {
    let bps = fee.bps;
    if bps == 0 {
        return 0;
    }
    let divisor = BPS_DENOMINATOR * FEE_UNIT;
    let units = (amount * bps as i128 + divisor / 2) / divisor;
    let raw = units.max(1) * FEE_UNIT;
    if fee.max_fee > 0 {
        raw.min(fee.max_fee)
    } else {
        raw
    }
}

fn load_giveaway(env: &Env, id: &BytesN<32>) -> Result<Giveaway, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Giveaway(id.clone()))
        .ok_or(Error::ChequeNotFound)
}

fn save_giveaway(env: &Env, id: &BytesN<32>, giveaway: &Giveaway) {
    let key = DataKey::Giveaway(id.clone());
    env.storage().persistent().set(&key, giveaway);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn token_client(env: &Env) -> Result<token::Client<'_>, Error> {
    let token_addr: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .ok_or(Error::NotInitialized)?;
    Ok(token::Client::new(env, &token_addr))
}

/// Marks the giveaway closed and returns what nobody claimed to `refund_to`.
fn close_giveaway(env: &Env, id: BytesN<32>, mut giveaway: Giveaway) -> Result<(), Error> {
    let remainder = giveaway.share * (giveaway.slots - giveaway.claimed) as i128;
    // Checks-Effects-Interactions
    giveaway.closed = true;
    save_giveaway(env, &id, &giveaway);
    if remainder > 0 {
        token_client(env)?.transfer(
            &env.current_contract_address(),
            &giveaway.refund_to,
            &remainder,
        );
    }
    env.events().publish(
        (symbol_short!("gv_close"), id),
        (giveaway.refund_to, remainder),
    );
    Ok(())
}

#[contract]
pub struct ChequeContract;

#[contractimpl]
impl ChequeContract {
    pub fn init(
        env: Env,
        admin: Address,
        authority: Address,
        guardian: Address,
        token: Address,
        config: Config,
        fee: FeeConfig,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        validate_config(&config)?;
        validate_fee(&fee)?;
        env.storage().instance().set(&DataKey::Fee, &fee);

        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Authority, &authority);
        env.storage().instance().set(&DataKey::Guardian, &guardian);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Config, &config);

        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);

        Ok(())
    }

    pub fn create_cheque(
        env: Env,
        funder: Address,
        cheque_id: BytesN<32>,
        refund_to: Address,
        amount: i128,
        expires_at: u64,
    ) -> Result<(), Error> {
        let config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)?;

        if config.paused {
            return Err(Error::ContractPaused);
        }

        funder.require_auth();

        if amount <= 0 || amount < config.min_amount || amount > config.max_amount {
            return Err(Error::AmountOutOfBounds);
        }

        let now = env.ledger().timestamp();
        if expires_at <= now || expires_at > now + MAX_EXPIRY_SECS {
            return Err(Error::InvalidExpiry);
        }

        let key = DataKey::Cheque(cheque_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::ChequeAlreadyExists);
        }

        let fee_config: FeeConfig = env
            .storage()
            .instance()
            .get(&DataKey::Fee)
            .ok_or(Error::NotInitialized)?;
        let fee = fee_for(amount, &fee_config);

        // Pull tokens from funder to contract escrow, and the fee to the treasury. Both are covered
        // by the funder's one signature, and either both happen or neither does.
        let token_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        let token_client = token::Client::new(&env, &token_addr);
        token_client.transfer(&funder, &env.current_contract_address(), &amount);
        if fee > 0 {
            token_client.transfer(&funder, &fee_config.treasury, &fee);
        }

        let cheque = Cheque {
            funder: funder.clone(),
            refund_to: refund_to.clone(),
            amount,
            expires_at,
            state: ChequeState::Active,
        };

        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);

        // Indexed event: (event_name, cheque_id)
        env.events().publish(
            (symbol_short!("created"), cheque_id),
            (funder, refund_to, amount, expires_at, fee),
        );

        Ok(())
    }

    pub fn lock(env: Env, cheque_id: BytesN<32>, to: Address, lock_secs: u64) -> Result<(), Error> {
        let config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)?;

        if config.paused {
            return Err(Error::ContractPaused);
        }

        let authority: Address = env
            .storage()
            .instance()
            .get(&DataKey::Authority)
            .ok_or(Error::NotInitialized)?;
        authority.require_auth();

        if lock_secs > config.max_lock_secs || lock_secs == 0 {
            return Err(Error::InvalidLockDuration);
        }

        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        if cheque.state != ChequeState::Active {
            return Err(Error::InvalidState);
        }

        let now = env.ledger().timestamp();
        if now >= cheque.expires_at {
            return Err(Error::ChequeExpired);
        }

        if to == env.current_contract_address() {
            return Err(Error::InvalidRecipient);
        }

        let unlock_after = now + lock_secs;
        let executable_after = if cheque.amount >= config.delay_threshold {
            now + config.delay_secs
        } else {
            now
        };

        // A lock that ends before the delay does could never be redeemed.
        if executable_after >= unlock_after {
            return Err(Error::InvalidLockDuration);
        }

        let lock_info = LockInfo {
            to: to.clone(),
            locked_at: now,
            unlock_after,
            executable_after,
        };

        cheque.state = ChequeState::Locked;

        let lock_key = DataKey::Lock(cheque_id.clone());
        env.storage().persistent().set(&lock_key, &lock_info);
        env.storage()
            .persistent()
            .extend_ttl(&lock_key, TTL_THRESHOLD, TTL_EXTEND_TO);

        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish(
            (symbol_short!("locked"), cheque_id),
            (to, unlock_after, executable_after),
        );

        Ok(())
    }

    pub fn unlock(env: Env, cheque_id: BytesN<32>) -> Result<(), Error> {
        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        if cheque.state != ChequeState::Locked {
            return Err(Error::InvalidState);
        }

        let lock_key = DataKey::Lock(cheque_id.clone());
        let lock_info: LockInfo = env
            .storage()
            .persistent()
            .get(&lock_key)
            .ok_or(Error::InvalidState)?;
        let now = env.ledger().timestamp();

        let authority: Address = env
            .storage()
            .instance()
            .get(&DataKey::Authority)
            .ok_or(Error::NotInitialized)?;

        // Authority can unlock anytime, or ANYONE after lock expiry
        if now < lock_info.unlock_after {
            authority.require_auth();
        }

        cheque.state = ChequeState::Active;
        env.storage().persistent().remove(&lock_key);

        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("unlocked"), cheque_id), ());

        Ok(())
    }

    pub fn veto(env: Env, cheque_id: BytesN<32>) -> Result<(), Error> {
        let guardian: Address = env
            .storage()
            .instance()
            .get(&DataKey::Guardian)
            .ok_or(Error::NotInitialized)?;
        guardian.require_auth();

        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        if cheque.state != ChequeState::Locked {
            return Err(Error::InvalidState);
        }

        let lock_key = DataKey::Lock(cheque_id.clone());
        let lock_info: LockInfo = env
            .storage()
            .persistent()
            .get(&lock_key)
            .ok_or(Error::InvalidState)?;
        let now = env.ledger().timestamp();

        if now >= lock_info.executable_after {
            return Err(Error::DelayPassed);
        }

        cheque.state = ChequeState::Active;
        env.storage().persistent().remove(&lock_key);

        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("vetoed"), cheque_id), ());

        Ok(())
    }

    pub fn redeem(env: Env, cheque_id: BytesN<32>) -> Result<(), Error> {
        // An incident pause must also stop payouts (cancel and refund stay open so funds can exit).
        let config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)?;
        if config.paused {
            return Err(Error::ContractPaused);
        }

        let authority: Address = env
            .storage()
            .instance()
            .get(&DataKey::Authority)
            .ok_or(Error::NotInitialized)?;
        authority.require_auth();

        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        if cheque.state != ChequeState::Locked {
            return Err(Error::InvalidState);
        }

        let lock_key = DataKey::Lock(cheque_id.clone());
        let lock_info: LockInfo = env
            .storage()
            .persistent()
            .get(&lock_key)
            .ok_or(Error::InvalidState)?;
        let now = env.ledger().timestamp();

        if now < lock_info.executable_after {
            return Err(Error::DelayNotMet);
        }

        if now >= lock_info.unlock_after {
            return Err(Error::LockExpired);
        }

        // Checks-Effects-Interactions: set state BEFORE the token transfer
        cheque.state = ChequeState::Redeemed;
        env.storage().persistent().remove(&lock_key);
        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let token_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        let token_client = token::Client::new(&env, &token_addr);
        token_client.transfer(
            &env.current_contract_address(),
            &lock_info.to,
            &cheque.amount,
        );

        env.events().publish(
            (symbol_short!("redeemed"), cheque_id),
            (lock_info.to, cheque.amount),
        );

        Ok(())
    }

    pub fn cancel(env: Env, cheque_id: BytesN<32>) -> Result<(), Error> {
        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        cheque.funder.require_auth();

        if cheque.state != ChequeState::Active {
            return Err(Error::InvalidState);
        }

        // Checks-Effects-Interactions
        cheque.state = ChequeState::Cancelled;
        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let token_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        let token_client = token::Client::new(&env, &token_addr);
        token_client.transfer(
            &env.current_contract_address(),
            &cheque.refund_to,
            &cheque.amount,
        );

        env.events().publish(
            (symbol_short!("cancelled"), cheque_id),
            (cheque.refund_to, cheque.amount),
        );

        Ok(())
    }

    pub fn refund(env: Env, cheque_id: BytesN<32>) -> Result<(), Error> {
        let key = DataKey::Cheque(cheque_id.clone());
        let mut cheque: Cheque = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)?;

        let now = env.ledger().timestamp();
        if now < cheque.expires_at {
            return Err(Error::ChequeNotExpired);
        }

        // Can only refund if Active, or Locked with lock expired
        match cheque.state {
            ChequeState::Active => {}
            ChequeState::Locked => {
                let lock_info: LockInfo = env
                    .storage()
                    .persistent()
                    .get(&DataKey::Lock(cheque_id.clone()))
                    .ok_or(Error::InvalidState)?;
                if now < lock_info.unlock_after {
                    return Err(Error::LockNotExpired);
                }
            }
            _ => return Err(Error::InvalidState),
        }

        // Checks-Effects-Interactions
        cheque.state = ChequeState::Refunded;
        env.storage()
            .persistent()
            .remove(&DataKey::Lock(cheque_id.clone()));
        env.storage().persistent().set(&key, &cheque);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let token_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        let token_client = token::Client::new(&env, &token_addr);
        token_client.transfer(
            &env.current_contract_address(),
            &cheque.refund_to,
            &cheque.amount,
        );

        env.events().publish(
            (symbol_short!("refunded"), cheque_id),
            (cheque.refund_to, cheque.amount),
        );

        Ok(())
    }

    // Giveaways: one pot, many claimants.

    /// Escrows `share * slots` and sends the platform fee on that total to the treasury, all under
    /// the funder's one signature.
    pub fn create_giveaway(
        env: Env,
        funder: Address,
        giveaway_id: BytesN<32>,
        refund_to: Address,
        share: i128,
        slots: u32,
        expires_at: u64,
    ) -> Result<(), Error> {
        let config = Self::config(env.clone())?;
        if config.paused {
            return Err(Error::ContractPaused);
        }
        funder.require_auth();

        // Shares stay under the delay threshold, so a giveaway can never skip the guardian's
        // veto window that large single payouts go through.
        if share < config.min_amount || share >= config.delay_threshold {
            return Err(Error::AmountOutOfBounds);
        }
        if slots == 0 || slots > MAX_SLOTS {
            return Err(Error::AmountOutOfBounds);
        }
        let total = share
            .checked_mul(slots as i128)
            .ok_or(Error::AmountOutOfBounds)?;
        if total > config.max_amount {
            return Err(Error::AmountOutOfBounds);
        }
        let now = env.ledger().timestamp();
        if expires_at <= now || expires_at > now + MAX_EXPIRY_SECS {
            return Err(Error::InvalidExpiry);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Giveaway(giveaway_id.clone()))
        {
            return Err(Error::ChequeAlreadyExists);
        }

        let fee_config = Self::fee(env.clone())?;
        let fee = fee_for(total, &fee_config);
        let token = token_client(&env)?;
        token.transfer(&funder, &env.current_contract_address(), &total);
        if fee > 0 {
            token.transfer(&funder, &fee_config.treasury, &fee);
        }

        save_giveaway(
            &env,
            &giveaway_id,
            &Giveaway {
                funder: funder.clone(),
                refund_to: refund_to.clone(),
                share,
                slots,
                claimed: 0,
                expires_at,
                closed: false,
            },
        );
        env.events().publish(
            (symbol_short!("gv_new"), giveaway_id),
            (funder, refund_to, share, slots, expires_at, fee),
        );
        Ok(())
    }

    /// Pays one share to `to`. Only the claim authority may call it, after it has verified the
    /// person; `claimant` identifies that person so they cannot be paid twice.
    pub fn claim_share(
        env: Env,
        giveaway_id: BytesN<32>,
        claimant: BytesN<32>,
        to: Address,
    ) -> Result<(), Error> {
        let config = Self::config(env.clone())?;
        if config.paused {
            return Err(Error::ContractPaused);
        }
        Self::authority(env.clone())?.require_auth();

        let mut giveaway = load_giveaway(&env, &giveaway_id)?;
        if giveaway.closed {
            return Err(Error::InvalidState);
        }
        if env.ledger().timestamp() >= giveaway.expires_at {
            return Err(Error::ChequeExpired);
        }
        let claim_key = DataKey::GiveawayClaim(giveaway_id.clone(), claimant);
        if env.storage().persistent().has(&claim_key) {
            return Err(Error::AlreadyClaimed);
        }
        if giveaway.claimed >= giveaway.slots {
            return Err(Error::GiveawayFull);
        }
        if to == env.current_contract_address() {
            return Err(Error::InvalidRecipient);
        }

        // Checks-Effects-Interactions
        giveaway.claimed += 1;
        env.storage().persistent().set(&claim_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&claim_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        save_giveaway(&env, &giveaway_id, &giveaway);
        token_client(&env)?.transfer(&env.current_contract_address(), &to, &giveaway.share);

        env.events().publish(
            (symbol_short!("gv_claim"), giveaway_id),
            (to, giveaway.share),
        );
        Ok(())
    }

    /// The funder ends the giveaway early and gets the unclaimed remainder back (not the fee).
    pub fn cancel_giveaway(env: Env, giveaway_id: BytesN<32>) -> Result<(), Error> {
        let giveaway = load_giveaway(&env, &giveaway_id)?;
        giveaway.funder.require_auth();
        if giveaway.closed {
            return Err(Error::InvalidState);
        }
        close_giveaway(&env, giveaway_id, giveaway)
    }

    /// After expiry anyone may send the unclaimed remainder back to `refund_to`.
    pub fn refund_giveaway(env: Env, giveaway_id: BytesN<32>) -> Result<(), Error> {
        let giveaway = load_giveaway(&env, &giveaway_id)?;
        if env.ledger().timestamp() < giveaway.expires_at {
            return Err(Error::ChequeNotExpired);
        }
        if giveaway.closed {
            return Err(Error::InvalidState);
        }
        close_giveaway(&env, giveaway_id, giveaway)
    }

    pub fn get_giveaway(env: Env, giveaway_id: BytesN<32>) -> Result<Giveaway, Error> {
        load_giveaway(&env, &giveaway_id)
    }

    pub fn has_claimed(env: Env, giveaway_id: BytesN<32>, claimant: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::GiveawayClaim(giveaway_id, claimant))
    }

    // Admin functions
    pub fn set_authority(env: Env, new_authority: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        env.storage()
            .instance()
            .set(&DataKey::Authority, &new_authority);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("authority"),), new_authority);
        Ok(())
    }

    pub fn set_guardian(env: Env, new_guardian: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        env.storage()
            .instance()
            .set(&DataKey::Guardian, &new_guardian);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("guardian"),), new_guardian);
        Ok(())
    }

    pub fn set_config(env: Env, new_config: Config) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        validate_config(&new_config)?;

        env.storage().instance().set(&DataKey::Config, &new_config);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("config"),), new_config.paused);
        Ok(())
    }

    /// Admin only: change the fee rate or treasury. Cheques already created are unaffected.
    pub fn set_fee(env: Env, fee: FeeConfig) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        validate_fee(&fee)?;

        env.storage().instance().set(&DataKey::Fee, &fee);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish(
            (symbol_short!("fee"),),
            (fee.treasury, fee.bps, fee.max_fee),
        );
        Ok(())
    }

    pub fn pause(env: Env) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let mut config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)?;
        config.paused = true;
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish((symbol_short!("paused"),), ());
        Ok(())
    }

    pub fn unpause(env: Env) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let mut config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)?;
        config.paused = false;
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish((symbol_short!("unpaused"),), ());
        Ok(())
    }

    pub fn transfer_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        env.storage()
            .instance()
            .set(&DataKey::PendingAdmin, &new_admin);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events()
            .publish((symbol_short!("adm_prop"),), new_admin);
        Ok(())
    }

    pub fn accept_admin(env: Env) -> Result<(), Error> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(Error::NoPendingAdmin)?;
        pending.require_auth();

        env.storage().instance().set(&DataKey::Admin, &pending);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish((symbol_short!("adm_acc"),), pending);
        Ok(())
    }

    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    // Views
    pub fn get_cheque(env: Env, cheque_id: BytesN<32>) -> Result<Cheque, Error> {
        let key = DataKey::Cheque(cheque_id);
        env.storage()
            .persistent()
            .get(&key)
            .ok_or(Error::ChequeNotFound)
    }

    /// Current lock for a cheque, if any (only present while state is `Locked`).
    pub fn get_lock(env: Env, cheque_id: BytesN<32>) -> Option<LockInfo> {
        env.storage().persistent().get(&DataKey::Lock(cheque_id))
    }

    /// Current fee rate and treasury.
    pub fn fee(env: Env) -> Result<FeeConfig, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Fee)
            .ok_or(Error::NotInitialized)
    }

    /// The fee, in token units, a funder would pay on top of `amount`.
    pub fn quote_fee(env: Env, amount: i128) -> Result<i128, Error> {
        Ok(fee_for(amount, &Self::fee(env)?))
    }

    pub fn config(env: Env) -> Result<Config, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)
    }

    pub fn admin(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)
    }

    pub fn authority(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Authority)
            .ok_or(Error::NotInitialized)
    }

    pub fn guardian(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Guardian)
            .ok_or(Error::NotInitialized)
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
