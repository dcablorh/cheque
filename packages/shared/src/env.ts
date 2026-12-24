import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';

// Load .env.local then .env from cwd and walk up to the workspace root.
// dotenv does not overwrite already-set process.env vars, so local overrides win.
function loadDotenvFiles() {
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    for (const file of ['.env.local', '.env']) {
      const candidate = path.resolve(dir, file);
      if (fs.existsSync(candidate)) {
        dotenv.config({ path: candidate });
      }
    }
    if (fs.existsSync(path.resolve(dir, 'pnpm-workspace.yaml'))) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}
loadDotenvFiles();

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),

  /** 32-byte hex key used to encrypt recipient metadata at rest. Required for recipient routes. */
  PAYROLL_DATA_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),

  // Databases
  DATABASE_URL: z.string().url().default('postgresql://cheque_user:cheque_password@localhost:5432/cheque_db'),
  REDIS_URL: z.union([z.literal(''), z.string().url()]).default('redis://localhost:6379'),

  // Stellar Network & Contracts
  STELLAR_NETWORK: z.enum(['TESTNET', 'PUBLIC']).default('TESTNET'),
  STELLAR_NETWORK_PASSPHRASE: z.string().default('Test SDF Network ; September 2015'),
  STELLAR_HORIZON_URL: z.string().url().default('https://horizon-testnet.stellar.org'),
  STELLAR_SOROBAN_RPC_URL: z.string().url().default('https://soroban-testnet.stellar.org'),
  USDC_ISSUER_ADDRESS: z
    .string()
    .length(56)
    .default('GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
  USDC_ASSET_CODE: z.string().default('USDC'),
  CHEQUE_CONTRACT_ID: z.string().optional(),
  /** USDC Stellar Asset Contract (SAC) id. Defaults to the Circle testnet SAC when unset. */
  BLEND_TESTNET_POOL: z.string().regex(/^C[A-Z2-7]{55}$/).optional(),
  USDC_SAC_CONTRACT_ID: z.string().optional(),
  CCTP_TOKEN_MESSENGER_MINTER: z.string().optional(),
  IRIS_API_URL: z.string().url().optional(),
  SOLANA_RPC_URL: z.string().url().optional(),
  SOLANA_USDC_MINT: z.string().optional(),

  // Keypairs & Signers (Secrets)
  CONTRACT_ADMIN_SECRET: z.string().min(56).optional(),
  CLAIM_AUTHORITY_SECRET: z.string().min(56).optional(),
  GUARDIAN_SECRET: z.string().min(56).optional(),
  FUNDING_ACCOUNT_SECRET: z.string().min(56).optional(),
  SETTLEMENT_ACCOUNT_SECRET: z.string().min(56).optional(),
  FEE_SOURCE_SECRET: z.string().min(56).optional(),
  CHANNEL_ACCOUNT_SECRETS: z.string().optional(), // Comma-separated list of channel secrets

  // Public Keys
  CONTRACT_ADMIN_PUBLIC: z.string().length(56).optional(),
  CLAIM_AUTHORITY_PUBLIC: z.string().length(56).optional(),
  SETTLEMENT_ACCOUNT_PUBLIC: z.string().length(56).optional(),
  FEE_SOURCE_PUBLIC: z.string().length(56).optional(),

  // Pricing (FX_GHS/NGN/USD are fallbacks; live rates come from FX_PROVIDER_URL)
  FX_GHS_PER_USDC: z.string().regex(/^\d+(\.\d{1,6})?$/).default('15.500000'),
  FX_NGN_PER_USDC: z.string().regex(/^\d+(\.\d{1,6})?$/).default('1550.000000'),
  FX_USD_PER_USDC: z.string().regex(/^\d+(\.\d{1,6})?$/).default('1.000000'),
  // Live FX provider (ExchangeRate-API open endpoint; no key required).
  FX_SECONDARY_URL: z.string().url().optional(),
  FX_MAX_SPREAD_PERCENT: z.coerce.number().positive().max(100).default(3),
  FX_PROVIDER_URL: z.string().url().default('https://open.er-api.com/v6/latest/USD'),
  FX_CACHE_TTL_SECONDS: z.coerce.number().int().min(30).max(86400).default(300),
  // Comma-separated corridor codes that accept new cheques (GH, NG, US).
  ENABLED_CORRIDORS: z.string().default('GH,NG,US,KE,GB,PH'),
  // How many proxies in front of the API append to X-Forwarded-For (0 = none). Used by rate limits.
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  // Platform fee in basis points of the cheque face value (130 = 1.3%). Collected from the sender's
  // wallet at cheque creation and paid to FEE_TREASURY_ADDRESS; the escrow itself holds face only.
  FEE_BPS: z.coerce.number().int().min(0).max(1000).default(130),
  // Most one cheque can be charged, in USDC (0 = no cap). Like FEE_BPS and the treasury, this is
  // written into the contract at deploy time; the API reads the live values from the contract.
  FEE_MAX_USDC: z.coerce.number().min(0).default(50),
  // Stellar account that receives the platform fee (needs a USDC trustline). Unset = no fee is charged.
  FEE_TREASURY_ADDRESS: z
    .string()
    .regex(/^G[A-Z2-7]{55}$/, 'FEE_TREASURY_ADDRESS must be a Stellar G... address')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  // Bearer token for the read-only /api/admin/* endpoints the admin dashboard calls server-to-server.
  // Unset = admin endpoints answer 503. Use a long random value (>= 32 chars).
  ADMIN_API_TOKEN: z.string().min(32).optional(),
  // The owner's email (also set on the web app), so the app can show them the Admin shortcut.
  SUPER_ADMIN_EMAIL: z.string().optional(),

  // Transactional email (sender login, payee OTP + cheque notifications)
  EMAIL_API_KEY: z.string().optional(),

  // Secret for the cron-triggered /api/internal/tick endpoint (Vercel sends it as a Bearer token)
  CRON_SECRET: z.string().optional(),

  // Security & App
  JWT_SECRET: z.string().min(32).default('development_jwt_secret_must_be_changed_in_prod'),
  OTP_SALT: z.string().min(32).default('development_otp_salt_must_be_changed_in_prod'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3100'),
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:3001'),
});

export type Env = z.infer<typeof EnvSchema>;

let cachedEnv: Env | null = null;

/**
 * Loads and validates environment variables.
 * Fails fast with clear error reporting if required configuration is missing or malformed.
 */
export function loadEnv(options: { requireSecrets?: boolean } = {}): Env {
  if (cachedEnv && !options.requireSecrets) {
    return cachedEnv;
  }

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('❌ FATAL: Invalid or missing environment configuration:');
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    throw new Error('Environment validation failed. See logs above.');
  }

  const env = parsed.data;

  // In production or when secrets are required, strictly check critical secrets
  if (options.requireSecrets || env.NODE_ENV === 'production') {
    const missing: string[] = [];
    if (!env.CLAIM_AUTHORITY_SECRET) missing.push('CLAIM_AUTHORITY_SECRET');
    if (!env.SETTLEMENT_ACCOUNT_SECRET) missing.push('SETTLEMENT_ACCOUNT_SECRET');
    if (!env.EMAIL_API_KEY) missing.push('EMAIL_API_KEY');

    // Reject default/weak JWT and OTP secrets in production or when secrets are required.
    const defaultJwt = 'development_jwt_secret_must_be_changed_in_prod';
    const defaultOtp = 'development_otp_salt_must_be_changed_in_prod';
    if (env.JWT_SECRET === defaultJwt || env.JWT_SECRET.length < 32) missing.push('JWT_SECRET');
    if (env.OTP_SALT === defaultOtp || env.OTP_SALT.length < 32) missing.push('OTP_SALT');

    if (missing.length > 0) {
      console.error('❌ FATAL: Missing required real credentials in environment:');
      for (const m of missing) {
        console.error(`  - ${m}`);
      }
      throw new Error(`Missing required credentials: ${missing.join(', ')}`);
    }
  }

  cachedEnv = env;
  return env;
}
