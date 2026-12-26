#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, Vec,
};

fn setup() -> (
    Env,
    Address,
    TokenClient<'static>,
    StellarAssetClient<'static>,
    PayrollVaultClient<'static>,
) {
    let env = Env::default();
    env.mock_all_auths();

    let token_admin = Address::generate(&env);
    let token_contract_id = env.register_stellar_asset_contract_v2(token_admin);
    let token_addr = token_contract_id.address();
    let token_client = TokenClient::new(&env, &token_addr);
    let token_admin_client = StellarAssetClient::new(&env, &token_addr);

    let contract_id = env.register(PayrollVault, ());
    let client = PayrollVaultClient::new(&env, &contract_id);
    client.init(&token_addr);

    (env, token_addr, token_client, token_admin_client, client)
}

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn create_batch_claim_once() {
    let (env, _, token, token_admin, client) = setup();
    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);
    let batch_id = hash(&env, 1);
    let employee_ref = hash(&env, 2);
    let blinding = hash(&env, 3);
    let amount = 100_000_000i128; // 10 USDC

    token_admin.mint(&funder, &amount);
    let commitment = client.commitment_of(&batch_id, &employee_ref, &amount, &blinding);
    let commitments = Vec::from_array(&env, [commitment.clone()]);
    let expires_at = env.ledger().timestamp() + 86_400;

    client.create_batch(
        &funder,
        &batch_id,
        &refund_to,
        &commitments,
        &amount,
        &expires_at,
    );
    assert_eq!(token.balance(&funder), 0);
    assert_eq!(token.balance(&client.address), amount);

    let returned = client.claim(&batch_id, &employee_ref, &amount, &blinding, &recipient);
    assert_eq!(returned, commitment);
    assert_eq!(token.balance(&recipient), amount);
    assert!(client.has_claimed(&batch_id, &commitment));

    // A second claim of the same commitment fails.
    let again = client.try_claim(&batch_id, &employee_ref, &amount, &blinding, &recipient);
    assert!(again.is_err());

    let batch = client.get_batch(&batch_id);
    assert_eq!(batch.claimed_total, amount);
}

#[test]
fn wrong_preimage_is_rejected() {
    let (env, _, _token, token_admin, client) = setup();
    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let recipient = Address::generate(&env);
    let batch_id = hash(&env, 4);
    let employee_ref = hash(&env, 5);
    let blinding = hash(&env, 6);
    let amount = 50_000_000i128;

    token_admin.mint(&funder, &amount);
    let commitment = client.commitment_of(&batch_id, &employee_ref, &amount, &blinding);
    client.create_batch(
        &funder,
        &batch_id,
        &refund_to,
        &Vec::from_array(&env, [commitment]),
        &amount,
        &(env.ledger().timestamp() + 86_400),
    );

    let wrong = client.try_claim(
        &batch_id,
        &employee_ref,
        &(amount + 1),
        &blinding,
        &recipient,
    );
    assert!(wrong.is_err());
}

#[test]
fn refund_returns_unclaimed_after_expiry() {
    let (env, _, token, token_admin, client) = setup();
    let funder = Address::generate(&env);
    let refund_to = Address::generate(&env);
    let batch_id = hash(&env, 7);
    let employee_ref = hash(&env, 8);
    let blinding = hash(&env, 9);
    let amount = 60_000_000i128;

    token_admin.mint(&funder, &amount);
    let commitment = client.commitment_of(&batch_id, &employee_ref, &amount, &blinding);
    let expires_at = env.ledger().timestamp() + 1_000;
    client.create_batch(
        &funder,
        &batch_id,
        &refund_to,
        &Vec::from_array(&env, [commitment]),
        &amount,
        &expires_at,
    );

    assert!(client.try_refund(&batch_id, &funder).is_err());

    env.ledger().set_timestamp(expires_at + 1);
    let remainder = client.refund(&batch_id, &funder);
    assert_eq!(remainder, amount);
    assert_eq!(token.balance(&refund_to), amount);
}

#[test]
fn cross_language_commitment_vector_matches_typescript() {
    let (env, _, _, _, client) = setup();
    let batch_id = BytesN::from_array(&env, &[0x11u8; 32]);
    let employee_ref = BytesN::from_array(&env, &[0x22u8; 32]);
    let blinding = BytesN::from_array(&env, &[0x33u8; 32]);
    let amount = 10_000_000i128;
    let got = client.commitment_of(&batch_id, &employee_ref, &amount, &blinding);
    let expected = BytesN::from_array(&env, &[0xd6, 0x17, 0x23, 0xd1, 0x73, 0x4e, 0x15, 0x55, 0xb6, 0xeb, 0x4d, 0x9b, 0xd3, 0xeb, 0x37, 0x19, 0xe5, 0xc7, 0xe7, 0x78, 0xcb, 0xd8, 0xdb, 0x48, 0x13, 0x12, 0x40, 0x84, 0xa6, 0x74, 0xcf, 0x49]);
    assert_eq!(got, expected);
}
