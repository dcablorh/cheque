#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, BytesN, Env,
};

fn setup_test() -> (
    Env,
    Address,
    Address,
    Address,
    Address,
    token::Client<'static>,
    StellarAssetClient<'static>,
    Address,
    ChequeContractClient<'static>,
) {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let authority = Address::generate(&env);
    let guardian = Address::generate(&env);

    let token_admin = Address::generate(&env);
    let token_contract_id = env.register_stellar_asset_contract_v2(token_admin);
    let token_addr = token_contract_id.address();
    let token_client = token::Client::new(&env, &token_addr);
    let token_admin_client = StellarAssetClient::new(&env, &token_addr);

    let contract_id = env.register(ChequeContract, ());
    let client = ChequeContractClient::new(&env, &contract_id);

    let config = Config {
        min_amount: 10_000_000,       // 1 USDC (10^7 stroops)
        max_amount: 10_000_000_000,   // 1,000 USDC
        max_lock_secs: 3600,          // 1 hour
        delay_threshold: 500_000_000, // 50 USDC
        delay_secs: 900,              // 15 mins delay for large cheques
        paused: false,
    };

    // The existing lifecycle tests run with the fee off; the fee tests switch it on.
    let fee_off = FeeConfig {
        treasury: Address::generate(&env),
        bps: 0,
        max_fee: 0,
    };
    client.init(
        &admin,
        &authority,
        &guardian,
        &token_addr,
        &config,
        &fee_off,
    );

    (
        env,
        admin,
        authority,
        guardian,
        token_addr,
        token_client,
        token_admin_client,
        contract_id,
        client,
    )
}

#[test]
fn test_create_lock_redeem_happy_path() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    let amount = 50_000_000i128; // 5 USDC
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[1u8; 32]);
    let now = env.ledger().timestamp();
    let expires_at = now + 86400; // 24 hours

    // 1. Create Cheque
    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);
    assert_eq!(token_client.balance(&contract_id), amount);
    assert_eq!(token_client.balance(&funder), 0);

    let chq = client.get_cheque(&cheque_id);
    assert_eq!(chq.state, ChequeState::Active);

    // 2. Lock to recipient
    client.lock(&cheque_id, &recipient, &1800); // 30 mins lock
    let chq_locked = client.get_cheque(&cheque_id);
    assert_eq!(chq_locked.state, ChequeState::Locked);

    // 3. Redeem to recipient
    client.redeem(&cheque_id);
    let chq_redeemed = client.get_cheque(&cheque_id);
    assert_eq!(chq_redeemed.state, ChequeState::Redeemed);
    assert_eq!(token_client.balance(&recipient), amount);
    assert_eq!(token_client.balance(&contract_id), 0);
}

#[test]
fn test_double_redeem_fails() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    let amount = 50_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[2u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);
    client.lock(&cheque_id, &recipient, &1800);
    client.redeem(&cheque_id);

    // Second redeem MUST fail with InvalidState
    let res = client.try_redeem(&cheque_id);
    assert_eq!(res, Err(Ok(Error::InvalidState)));
}

#[test]
fn test_redeem_without_lock_fails() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);

    let amount = 50_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[3u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);

    // Attempt redeem directly from Active without locking
    let res = client.try_redeem(&cheque_id);
    assert_eq!(res, Err(Ok(Error::InvalidState)));
}

#[test]
fn test_delay_threshold_and_veto() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    // Amount >= 50 USDC triggers delay (900 seconds)
    let large_amount = 600_000_000i128; // 60 USDC
    token_admin_client.mint(&funder, &large_amount);

    let cheque_id = BytesN::from_array(&env, &[4u8; 32]);
    let now = env.ledger().timestamp();
    let expires_at = now + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &large_amount, &expires_at);
    client.lock(&cheque_id, &recipient, &1800);

    // Attempting to redeem immediately fails because delay is not met
    let early_redeem = client.try_redeem(&cheque_id);
    assert_eq!(early_redeem, Err(Ok(Error::DelayNotMet)));

    // Guardian vetoes before executable_after
    client.veto(&cheque_id);

    // Cheque goes back to Active
    let chq = client.get_cheque(&cheque_id);
    assert_eq!(chq.state, ChequeState::Active);
    assert_eq!(client.get_lock(&cheque_id), None);
}

#[test]
fn test_cancel_active_and_blocked_after_lock() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    let amount = 20_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[5u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);

    // Lock it
    client.lock(&cheque_id, &recipient, &1800);

    // Cancel after lock fails! (Prevents race abuse)
    let cancel_res = client.try_cancel(&cheque_id);
    assert_eq!(cancel_res, Err(Ok(Error::InvalidState)));

    // Unlock it back to Active
    client.unlock(&cheque_id);

    // Cancel from Active succeeds and refunds to refund_to
    client.cancel(&cheque_id);
    assert_eq!(token_client.balance(&refund_to), amount);
    assert_eq!(token_client.balance(&contract_id), 0);
    assert_eq!(client.get_cheque(&cheque_id).state, ChequeState::Cancelled);
}

#[test]
fn test_refund_lifecycle() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);

    let amount = 30_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[6u8; 32]);
    let now = env.ledger().timestamp();
    let expires_at = now + 1000;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);

    // Refund before expiry fails
    let early_refund = client.try_refund(&cheque_id);
    assert_eq!(early_refund, Err(Ok(Error::ChequeNotExpired)));

    // Advance time past expiry
    env.ledger().set_timestamp(expires_at + 1);

    // Anyone can trigger refund after expiry
    client.refund(&cheque_id);
    assert_eq!(token_client.balance(&refund_to), amount);
    assert_eq!(token_client.balance(&contract_id), 0);
    assert_eq!(client.get_cheque(&cheque_id).state, ChequeState::Refunded);
}

#[test]
fn test_lock_expiry_and_anyone_unlock() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    let amount = 40_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[7u8; 32]);
    let now = env.ledger().timestamp();
    let expires_at = now + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);
    client.lock(&cheque_id, &recipient, &600); // 10 mins lock

    // Advance time past lock duration (600s)
    env.ledger().set_timestamp(now + 601);

    // Redeem fails because lock is expired
    let redeem_res = client.try_redeem(&cheque_id);
    assert_eq!(redeem_res, Err(Ok(Error::LockExpired)));

    // Anyone can unlock after lock expiry without authority auth
    client.unlock(&cheque_id);
    assert_eq!(client.get_cheque(&cheque_id).state, ChequeState::Active);
}

#[test]
fn test_pause_semantics() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);

    let amount = 25_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let cheque_id = BytesN::from_array(&env, &[8u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;

    client.create_cheque(&funder, &cheque_id, &refund_to, &amount, &expires_at);

    // Admin pauses contract
    client.pause();

    // Create new cheque is blocked while paused
    let funder2 = Address::generate(&env);
    token_admin_client.mint(&funder2, &amount);
    let cheque_id2 = BytesN::from_array(&env, &[9u8; 32]);
    let create_paused =
        client.try_create_cheque(&funder2, &cheque_id2, &refund_to, &amount, &expires_at);
    assert_eq!(create_paused, Err(Ok(Error::ContractPaused)));

    // But cancel is NEVER blocked by pause!
    client.cancel(&cheque_id);
    assert_eq!(client.get_cheque(&cheque_id).state, ChequeState::Cancelled);
}

#[test]
fn test_amount_bounds_and_duplicate_ids() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);

    token_admin_client.mint(&funder, &100_000_000_000i128);

    let cheque_id = BytesN::from_array(&env, &[10u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;

    // Below min amount (min is 10_000_000)
    let too_small =
        client.try_create_cheque(&funder, &cheque_id, &refund_to, &5_000_000i128, &expires_at);
    assert_eq!(too_small, Err(Ok(Error::AmountOutOfBounds)));

    // Above max amount (max is 10_000_000_000)
    let too_large = client.try_create_cheque(
        &funder,
        &cheque_id,
        &refund_to,
        &20_000_000_000i128,
        &expires_at,
    );
    assert_eq!(too_large, Err(Ok(Error::AmountOutOfBounds)));

    // Valid create
    client.create_cheque(
        &funder,
        &cheque_id,
        &refund_to,
        &50_000_000i128,
        &expires_at,
    );

    // Duplicate cheque ID rejected
    let duplicate = client.try_create_cheque(
        &funder,
        &cheque_id,
        &refund_to,
        &50_000_000i128,
        &expires_at,
    );
    assert_eq!(duplicate, Err(Ok(Error::ChequeAlreadyExists)));
}

#[test]
fn test_two_step_admin_transfer() {
    let (env, admin, _, _, _, _, _, _, client) = setup_test();

    let new_admin = Address::generate(&env);

    // Step 1: initiate transfer
    client.transfer_admin(&new_admin);
    assert_eq!(client.admin(), admin);

    // Step 2: accept admin
    client.accept_admin();
    assert_eq!(client.admin(), new_admin);
}

#[test]
fn test_fuzz_state_machine_invariant() {
    // Invariant: contract token balance == sum of non-terminal cheque amounts
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();

    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);

    let total_mint = 500_000_000i128;
    token_admin_client.mint(&funder, &total_mint);

    let cheque_ids: [BytesN<32>; 5] = [
        BytesN::from_array(&env, &[11u8; 32]),
        BytesN::from_array(&env, &[12u8; 32]),
        BytesN::from_array(&env, &[13u8; 32]),
        BytesN::from_array(&env, &[14u8; 32]),
        BytesN::from_array(&env, &[15u8; 32]),
    ];

    let amounts: [i128; 5] = [20_000_000, 30_000_000, 40_000_000, 25_000_000, 35_000_000];

    let mut expected_escrow = 0i128;

    // Create 5 cheques
    for i in 0..5 {
        let exp = env.ledger().timestamp() + 5000 + (i as u64 * 100);
        client.create_cheque(&funder, &cheque_ids[i], &refund_to, &amounts[i], &exp);
        expected_escrow += amounts[i];
        assert_eq!(token_client.balance(&contract_id), expected_escrow);
    }

    // Cheque 0: Lock & Redeem -> terminal
    client.lock(&cheque_ids[0], &recipient, &1000);
    client.redeem(&cheque_ids[0]);
    expected_escrow -= amounts[0];
    assert_eq!(token_client.balance(&contract_id), expected_escrow);

    // Cheque 1: Cancel -> terminal
    client.cancel(&cheque_ids[1]);
    expected_escrow -= amounts[1];
    assert_eq!(token_client.balance(&contract_id), expected_escrow);

    // Cheque 2: Lock & Unlock -> still Active (non-terminal)
    client.lock(&cheque_ids[2], &recipient, &1000);
    client.unlock(&cheque_ids[2]);
    assert_eq!(token_client.balance(&contract_id), expected_escrow);

    // Cheque 3: Expire & Refund -> terminal
    env.ledger()
        .set_timestamp(env.ledger().timestamp() + 10_000);
    client.refund(&cheque_ids[3]);
    expected_escrow -= amounts[3];
    assert_eq!(token_client.balance(&contract_id), expected_escrow);

    // Final balance matches exact sum of remaining active cheques (cheque 2 & cheque 4)
    let remaining_sum = amounts[2] + amounts[4];
    assert_eq!(expected_escrow, remaining_sum);
    assert_eq!(token_client.balance(&contract_id), remaining_sum);
}

#[test]
fn test_config_validation() {
    let (env, admin, authority, guardian, token_addr, _, _, _, client) = setup_test();

    let bad = Config {
        min_amount: 0,
        max_amount: 10,
        max_lock_secs: 3600,
        delay_threshold: 0,
        delay_secs: 0,
        paused: false,
    };
    assert_eq!(client.try_set_config(&bad), Err(Ok(Error::InvalidConfig)));

    let inverted = Config {
        min_amount: 100,
        max_amount: 10,
        ..bad.clone()
    };
    assert_eq!(
        client.try_set_config(&inverted),
        Err(Ok(Error::InvalidConfig))
    );

    let no_lock = Config {
        min_amount: 1,
        max_lock_secs: 0,
        ..bad.clone()
    };
    assert_eq!(
        client.try_set_config(&no_lock),
        Err(Ok(Error::InvalidConfig))
    );

    // A fresh contract rejects a bad config at init, too.
    let id2 = env.register(ChequeContract, ());
    let c2 = ChequeContractClient::new(&env, &id2);
    assert_eq!(
        c2.try_init(
            &admin,
            &authority,
            &guardian,
            &token_addr,
            &bad,
            &FeeConfig {
                treasury: admin.clone(),
                bps: 130,
                max_fee: 0
            },
        ),
        Err(Ok(Error::InvalidConfig))
    );
}

#[test]
fn test_expiry_is_capped_and_zero_amount_rejected() {
    let (env, _, _, _, _, _, token_admin_client, _, client) = setup_test();
    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    token_admin_client.mint(&funder, &100_000_000);
    let now = env.ledger().timestamp();

    let too_far = BytesN::from_array(&env, &[30u8; 32]);
    let far = now + MAX_EXPIRY_SECS + 1;
    assert_eq!(
        client.try_create_cheque(&funder, &too_far, &refund_to, &20_000_000, &far),
        Err(Ok(Error::InvalidExpiry))
    );

    let zero = BytesN::from_array(&env, &[31u8; 32]);
    assert_eq!(
        client.try_create_cheque(&funder, &zero, &refund_to, &0, &(now + 86400)),
        Err(Ok(Error::AmountOutOfBounds))
    );
    let negative = BytesN::from_array(&env, &[32u8; 32]);
    assert_eq!(
        client.try_create_cheque(&funder, &negative, &refund_to, &-5, &(now + 86400)),
        Err(Ok(Error::AmountOutOfBounds))
    );

    // Exactly the cap is fine.
    let ok = BytesN::from_array(&env, &[33u8; 32]);
    client.create_cheque(
        &funder,
        &ok,
        &refund_to,
        &20_000_000,
        &(now + MAX_EXPIRY_SECS),
    );
}

#[test]
fn test_pause_blocks_redeem_but_not_exit() {
    let (env, _, _, _, _, token_client, token_admin_client, _, client) = setup_test();
    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);
    let amount = 20_000_000i128;
    token_admin_client.mint(&funder, &amount);

    let id = BytesN::from_array(&env, &[40u8; 32]);
    client.create_cheque(
        &funder,
        &id,
        &refund_to,
        &amount,
        &(env.ledger().timestamp() + 86400),
    );
    client.lock(&id, &recipient, &600);

    client.pause();
    assert_eq!(client.try_redeem(&id), Err(Ok(Error::ContractPaused)));

    client.unpause();
    client.redeem(&id);
    assert_eq!(token_client.balance(&recipient), amount);
}

/// The live fee: 1.3%, never more than 50 USDC.
fn live_fee(treasury: &Address) -> FeeConfig {
    FeeConfig {
        treasury: treasury.clone(),
        bps: 130,
        max_fee: 500_000_000,
    }
}

/// Turns the fee on and returns the treasury that receives it.
fn with_fee(env: &Env, client: &ChequeContractClient) -> Address {
    let treasury = Address::generate(env);
    client.set_fee(&live_fee(&treasury));
    treasury
}

#[test]
fn test_fee_is_paid_on_top_in_the_same_call() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();
    let treasury = with_fee(&env, &client);
    let funder = Address::generate(&env);
    let amount = 1_000_000_000i128; // 100 USDC
    let fee = 13_000_000i128; // 1.30 USDC
    token_admin_client.mint(&funder, &(amount + fee));
    assert_eq!(client.quote_fee(&amount), fee);

    let id = BytesN::from_array(&env, &[40u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;
    client.create_cheque(&funder, &id, &funder, &amount, &expires_at);

    assert_eq!(token_client.balance(&treasury), fee);
    assert_eq!(token_client.balance(&contract_id), amount);
    assert_eq!(token_client.balance(&funder), 0);
    assert_eq!(client.get_cheque(&id).amount, amount);

    // Cancelling returns the cheque amount; the treasury keeps the fee.
    client.cancel(&id);
    assert_eq!(token_client.balance(&funder), amount);
    assert_eq!(token_client.balance(&treasury), fee);
}

#[test]
fn test_funder_who_cannot_cover_the_fee_creates_nothing() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();
    let treasury = with_fee(&env, &client);
    let funder = Address::generate(&env);
    let amount = 1_000_000_000i128;
    token_admin_client.mint(&funder, &amount); // enough for the cheque, not the fee

    let id = BytesN::from_array(&env, &[41u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;
    assert!(client
        .try_create_cheque(&funder, &id, &funder, &amount, &expires_at)
        .is_err());
    assert_eq!(token_client.balance(&funder), amount);
    assert_eq!(token_client.balance(&contract_id), 0);
    assert_eq!(token_client.balance(&treasury), 0);
    assert!(client.try_get_cheque(&id).is_err());
}

#[test]
fn test_fee_rounding_and_limits() {
    let (env, _, _, _, _, _, _, _, client) = setup_test();
    let treasury = with_fee(&env, &client);
    // Same values as the API's computeFeeStroops: half up to 6 decimals, never zero.
    assert_eq!(client.quote_fee(&64_516_120), 838_710);
    assert_eq!(client.quote_fee(&10_000_000), 130_000);
    assert_eq!(client.quote_fee(&10), 10);
    // 50 USDC cap: reached at about 3,846 USDC, so every cheque of 4,000 and above pays exactly 50.
    assert_eq!(client.quote_fee(&38_000_000_000), 494_000_000);
    assert_eq!(client.quote_fee(&40_000_000_000), 500_000_000);
    assert_eq!(client.quote_fee(&1_000_000_000_000), 500_000_000);

    let mut bad = live_fee(&treasury);
    bad.bps = 1_001;
    assert_eq!(client.try_set_fee(&bad), Err(Ok(Error::InvalidFee)));
    bad.bps = 130;
    bad.max_fee = -1;
    assert_eq!(client.try_set_fee(&bad), Err(Ok(Error::InvalidFee)));

    let mut off = live_fee(&treasury);
    off.bps = 0;
    client.set_fee(&off);
    assert_eq!(client.quote_fee(&10_000_000), 0);
}

#[test]
fn test_lock_must_outlast_delay_and_not_target_contract() {
    let (env, _, _, _, _, _, token_admin_client, contract_id, client) = setup_test();
    let funder = Address::generate(&env);
    let recipient = Address::generate(&env);
    let amount = 600_000_000i128; // above the delay threshold
    token_admin_client.mint(&funder, &amount);
    let id = BytesN::from_array(&env, &[42u8; 32]);
    let expires_at = env.ledger().timestamp() + 86400;
    client.create_cheque(&funder, &id, &funder, &amount, &expires_at);

    assert_eq!(
        client.try_lock(&id, &recipient, &900),
        Err(Ok(Error::InvalidLockDuration))
    );
    assert_eq!(
        client.try_lock(&id, &contract_id, &1800),
        Err(Ok(Error::InvalidRecipient))
    );
    client.lock(&id, &recipient, &1800);
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

#[test]
fn test_giveaway_pays_equal_shares_once_per_claimant() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();
    let treasury = with_fee(&env, &client);
    let funder = Address::generate(&env);
    // 3 winners x 10 USDC, plus 1.3% of 30 USDC.
    let (share, total, fee) = (100_000_000i128, 300_000_000i128, 3_900_000i128);
    token_admin_client.mint(&funder, &(total + fee));
    let g = id(&env, 60);
    let expires_at = env.ledger().timestamp() + 86400;
    client.create_giveaway(&funder, &g, &funder, &share, &3, &expires_at);
    assert_eq!(token_client.balance(&contract_id), total);
    assert_eq!(token_client.balance(&treasury), fee);
    assert_eq!(token_client.balance(&funder), 0);

    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let c = Address::generate(&env);
    client.claim_share(&g, &id(&env, 1), &a);
    assert_eq!(token_client.balance(&a), share);
    assert!(client.has_claimed(&g, &id(&env, 1)));
    // The same person again, even to another wallet.
    assert_eq!(
        client.try_claim_share(&g, &id(&env, 1), &b),
        Err(Ok(Error::AlreadyClaimed))
    );
    client.claim_share(&g, &id(&env, 2), &b);
    client.claim_share(&g, &id(&env, 3), &c);
    assert_eq!(
        client.try_claim_share(&g, &id(&env, 4), &c),
        Err(Ok(Error::GiveawayFull))
    );
    assert_eq!(token_client.balance(&contract_id), 0);
    assert_eq!(client.get_giveaway(&g).claimed, 3);
}

#[test]
fn test_giveaway_returns_only_the_unclaimed_remainder() {
    let (env, _, _, _, _, token_client, token_admin_client, contract_id, client) = setup_test();
    let treasury = with_fee(&env, &client);
    let funder = Address::generate(&env);
    let share = 100_000_000i128;
    token_admin_client.mint(&funder, &1_000_000_000);
    let expires_at = env.ledger().timestamp() + 86400;

    // Funder cancels after one claim.
    let g = id(&env, 61);
    client.create_giveaway(&funder, &g, &funder, &share, &4, &expires_at);
    client.claim_share(&g, &id(&env, 1), &Address::generate(&env));
    let before = token_client.balance(&funder);
    client.cancel_giveaway(&g);
    assert_eq!(token_client.balance(&funder) - before, share * 3);
    assert_eq!(token_client.balance(&treasury), 5_200_000); // fee is kept
    assert_eq!(token_client.balance(&contract_id), 0);
    assert_eq!(client.try_cancel_giveaway(&g), Err(Ok(Error::InvalidState)));
    assert_eq!(
        client.try_claim_share(&g, &id(&env, 2), &funder),
        Err(Ok(Error::InvalidState))
    );

    // Anyone can refund after expiry, not before; nobody can claim then.
    let h = id(&env, 62);
    client.create_giveaway(&funder, &h, &funder, &share, &2, &expires_at);
    assert_eq!(
        client.try_refund_giveaway(&h),
        Err(Ok(Error::ChequeNotExpired))
    );
    env.ledger().set_timestamp(expires_at);
    assert_eq!(
        client.try_claim_share(&h, &id(&env, 1), &funder),
        Err(Ok(Error::ChequeExpired))
    );
    let before = token_client.balance(&funder);
    client.refund_giveaway(&h);
    assert_eq!(token_client.balance(&funder) - before, share * 2);
    assert_eq!(client.try_refund_giveaway(&h), Err(Ok(Error::InvalidState)));
}

#[test]
fn test_giveaway_limits_and_pause() {
    let (env, _, _, _, _, _, token_admin_client, contract_id, client) = setup_test();
    let funder = Address::generate(&env);
    token_admin_client.mint(&funder, &100_000_000_000);
    let expires_at = env.ledger().timestamp() + 86400;
    let g = id(&env, 63);
    let try_create = |share: i128, slots: u32| {
        client.try_create_giveaway(&funder, &g, &funder, &share, &slots, &expires_at)
    };
    // Below the minimum, at the delay threshold, no slots, too many slots, total over the maximum.
    assert_eq!(try_create(1, 2), Err(Ok(Error::AmountOutOfBounds)));
    assert_eq!(
        try_create(500_000_000, 2),
        Err(Ok(Error::AmountOutOfBounds))
    );
    assert_eq!(try_create(10_000_000, 0), Err(Ok(Error::AmountOutOfBounds)));
    assert_eq!(
        try_create(10_000_000, 10_001),
        Err(Ok(Error::AmountOutOfBounds))
    );
    assert_eq!(
        try_create(400_000_000, 26),
        Err(Ok(Error::AmountOutOfBounds))
    );

    client.create_giveaway(&funder, &g, &funder, &10_000_000, &2, &expires_at);
    assert_eq!(
        try_create(10_000_000, 2),
        Err(Ok(Error::ChequeAlreadyExists))
    );
    assert_eq!(
        client.try_claim_share(&g, &id(&env, 1), &contract_id),
        Err(Ok(Error::InvalidRecipient))
    );
    client.pause();
    assert_eq!(
        client.try_claim_share(&g, &id(&env, 1), &funder),
        Err(Ok(Error::ContractPaused))
    );
    // Money can always leave back to the funder.
    client.cancel_giveaway(&g);
}
