import { localTestnet } from './local-testnet.js';
import fastify, { type FastifyInstance } from 'fastify';
import type { IncomingMessage, ServerResponse } from 'node:http';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import crypto from 'node:crypto';
import { loadEnv, logger } from '@cheque/shared';
import {
  getPool,
  closePool,
  runMigrations,
} from '@cheque/core';
import {
  SenderAuthService,
  OtpService,
  EmailClient,
  normalizeEmail,
  otpEmail,
} from '@cheque/notify';
import { createOutboxWorker } from './outbox-worker.js';
import { buildChainHandlerFromEnv } from './chain-runtime.js';
import { createChainAppliedHook, registerChequeRoutes, startSweeper, sweepExpiredCheques } from './cheque-service.js';
import { buildCctpAdapterFromEnv, buildCctpHandlerFromEnv } from './cctp-runtime.js';
import { RateLimiter } from './rate-limit.js';
import { clientIp } from './client-ip.js';
import { safeEqual } from './admin-routes.js';
import { createGiveawayOperationHandler, registerGiveawayRoutes } from './giveaway-service.js';
import { EnvKeypairSigner } from '@cheque/chain';
import { registerAdminRoutes } from './admin-routes.js';
import { registerPayrollRoutes } from './payroll-service.js';
import { registerOrganizationRoutes } from './organization-service.js';
import { registerEnterprisePayrollRoutes } from './enterprise-payroll-service.js';
import { syncActivePayrollBatches } from './payroll-indexer.js';
import { registerRecurringRoutes, runDuePayrollSchedules } from './recurring-service.js';
import { registerEmployeeRoutes } from './employee-service.js';

export async function buildApp() {
  const env = loadEnv();
  const app = fastify({
    logger: false, // Using our PII-masking logger
    bodyLimit: 256 * 1024,
  });

  // Preserve raw request body string for HMAC signature verification
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    try {
      const rawString = body.toString('utf8');
      (req as any).rawBody = rawString;
      const parsed = JSON.parse(rawString);
      done(null, parsed);
    } catch (err: any) {
      done(err, undefined);
    }
  });

  await app.register(sensible);
  // Baseline security headers (defence in depth; no external dependency).
  app.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('X-XSS-Protection', '0');
    if (env.NODE_ENV === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });
  // Browsers never send a trailing slash in the Origin header, so normalize
  // the configured URL (e.g. "https://app.example.com/") before matching.
  const corsOrigins = [env.NEXT_PUBLIC_APP_URL, 'http://localhost:3100', ...(env.NODE_ENV === 'development' ? ['http://127.0.0.1:3100'] : [])].map(
    (o) => (o.endsWith('/') ? o.slice(0, -1) : o),
  );
  await app.register(cors, {
    origin: corsOrigins,
    credentials: true,
  });

  const rateLimiter = new RateLimiter(env.REDIS_URL);
  app.addHook('preHandler', async (request, reply) => {
    const ip = clientIp(request, env.TRUSTED_PROXY_HOPS);
    // Routes are served under /api; match on the route itself.
    const path = request.url.split('?')[0].replace(/^\/api(?=\/)/, '');
    let result: { allowed: boolean; retryAfter: number } | null = null;
    if (path === '/auth/email/otp/request')
      result = await rateLimiter.check(`rl:auth:req:${ip}`, 10, 60);
    else if (path === '/auth/email/otp/verify')
      result = await rateLimiter.check(`rl:auth:verify:${ip}`, 20, 60);
    else if (path.startsWith('/claim/') && (path.endsWith('/otp/send') || path.endsWith('/otp/verify')))
      result = await rateLimiter.check(`rl:claim:otp:${ip}`, 10, 60);
    else if (path.startsWith('/claim/') && path.endsWith('/redeem'))
      result = await rateLimiter.check(`rl:claim:redeem:${ip}`, 20, 60);
    else if (path.startsWith('/claim/') && path.includes('/payout-quote'))
      result = await rateLimiter.check(`rl:claim:quote:${ip}`, 30, 60);
    else if (path.startsWith('/payroll/claim/') && path.endsWith('/sponsor'))
      result = await rateLimiter.check(`rl:payroll:sponsor:${ip}`, 20, 60);
    else if (path.startsWith('/organizations/') && path.endsWith('/recipients/import'))
      result = await rateLimiter.check(`rl:payroll:import:${ip}`, 10, 60);
    else if (path.startsWith('/payroll/claim/'))
      result = await rateLimiter.check(`rl:payroll:claim:${ip}`, 40, 60);
    else if (path.startsWith('/organizations/') && path.includes('/payroll/'))
      result = await rateLimiter.check(`rl:payroll:org:${ip}`, 120, 60);
    else if (path.startsWith('/employee/'))
      result = await rateLimiter.check(`rl:payroll:emp:${ip}`, 60, 60);
    if (result && !result.allowed) {
      return reply.code(429).send({
        statusCode: 429,
        error: 'Too Many Requests',
        message: `Too many requests. Retry in ${result.retryAfter} seconds.`,
        retryAfter: result.retryAfter,
      });
    }
  });

  const pool = getPool({
    connectionString: env.DATABASE_URL,
  });

  // Automatically ensure database schema & reconciliation view are migrated
  try {
    await runMigrations(pool);
    logger.info('Database migrations verified and up-to-date.');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`Database migration error on startup: ${msg}`);
  }

  // Notification & Auth Clients (email only; sender login and alerts go through Resend)
  const emailOtpService = new OtpService({
    salt: env.OTP_SALT,
    redisUrl: env.REDIS_URL,
    normalize: normalizeEmail,
  });
  await emailOtpService.init();

  // Tests always capture codes locally (never hit a real email provider).
  // Development captures only when no email API key is configured.
  // Never active in production.
  const devConsoleEmail =
    env.NODE_ENV === 'test' || (env.NODE_ENV === 'development' && !env.EMAIL_API_KEY);
  const outboundEmail: { to: string; subject: string; text: string }[] = [];
  const emailClient = devConsoleEmail
    ? ({
        async sendEmail(params: { to: string; subject: string; text: string }) {
          outboundEmail.push(params);
          if (env.NODE_ENV === 'development') {
            console.log(`
[DEV EMAIL -> ${params.to}] ${params.subject}
${params.text}
`);
          }
          return {};
        },
      } as unknown as EmailClient)
    : new EmailClient({ apiKey: env.EMAIL_API_KEY });

  const authService = new SenderAuthService(
    {
      jwtSecret: env.JWT_SECRET,
      redisUrl: env.REDIS_URL,
    },
    pool,
    emailOtpService
  );
  await authService.init();

  // Background workers (outbox processor + expiry sweeper) need a long-running process.
  // On Vercel the API runs as serverless functions, so workers are disabled there and the
  // work is driven by the cron-ticked /api/internal/tick endpoint instead.
  const backgroundWorkersEnabled =
    process.env.VERCEL !== '1' && process.env.DISABLE_BACKGROUND_WORKERS !== '1' && env.NODE_ENV !== 'test';

  // Initialize and start BullMQ outbox worker
  const chain = await buildChainHandlerFromEnv(env, pool, createChainAppliedHook(pool, env.STELLAR_NETWORK));
  const cctpAdapter = buildCctpAdapterFromEnv(env);
  const onGiveawayOperation =
    chain && env.CLAIM_AUTHORITY_SECRET
      ? createGiveawayOperationHandler({
          pool,
          chain: chain.client,
          authority: new EnvKeypairSigner(env.CLAIM_AUTHORITY_SECRET),
          settlementPublicKey: env.SETTLEMENT_ACCOUNT_PUBLIC,
          cctp: cctpAdapter,
        })
      : undefined;
  const outboxWorker = createOutboxWorker({
    onGiveawayOperation,
    // Without Redis the processor polls the outbox table directly (used on Vercel).
    redisUrl: backgroundWorkersEnabled ? env.REDIS_URL : undefined,
    onChainOperation: chain?.handler,
    onCctpOperation: buildCctpHandlerFromEnv(env, pool, cctpAdapter),
    emailClient,
  });
  if (backgroundWorkersEnabled) outboxWorker.start();

  const stopSweeper = backgroundWorkersEnabled ? startSweeper(pool) : () => undefined;

  // Clean shutdown hook
  app.addHook('onClose', async () => {
    stopSweeper();
    outboxWorker.stop();
    await closePool();
  });

  // All routes live under the /api prefix: in Vercel services mode the public rewrite
  // { "source": "/api/(.*)", "destination": { "service": "api" } } forwards the ORIGINAL
  // path (/api/...) to this service, so the routes must carry the prefix themselves.
  await app.register(async function apiRoutes(apiApp: FastifyInstance) {
  // Health check endpoint
  apiApp.get('/health', async () => {
    let dbOk = false;
    try {
      await pool.query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }

    return {
      status: dbOk ? 'ok' : 'degraded',
      service: 'digital-cheques-ghana-api',
      stellarNetwork: env.STELLAR_NETWORK,
      usdcIssuer: env.USDC_ISSUER_ADDRESS,
      database: dbOk ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    };
  });

  // Cron entrypoint for background work on serverless: processes the outbox and sweeps
  // expired cheques. Vercel Cron calls it every minute with an Authorization header.
  apiApp.post('/internal/tick', async (request, reply) => {
    const expected = env.CRON_SECRET;
    if (!expected) return reply.code(503).send({ error: 'CRON_SECRET is not configured.' });
    if (request.headers.authorization !== `Bearer ${expected}`) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    const processed = await outboxWorker.pollAndProcess();
    const swept = await sweepExpiredCheques(pool);
    const payrollLedger = await syncActivePayrollBatches(pool, env.STELLAR_SOROBAN_RPC_URL, env.STELLAR_NETWORK).catch(
      () => [],
    );
    const recurring = await runDuePayrollSchedules(pool, { dataKey: env.PAYROLL_DATA_KEY }).catch(() => ({
      processed: 0,
      created: [],
      errors: [],
    }));
    return { ok: true, processed, swept, payrollLedger, recurring };
  });

  if (devConsoleEmail && process.env.LOCAL_TESTNET_INBOX === 'true') {
    apiApp.get('/local/inbox', async (request, reply) => {
      if (!localTestnet(env, request)) return reply.notFound();
      reply.header('Cache-Control', 'no-store');
      return { messages: outboundEmail.slice(-30).reverse() };
    });
  }

  // --- SENDER AUTHENTICATION ROUTES (email OTP) ---

  // --- EMAIL SENDER AUTHENTICATION ROUTES (PRD v4) ---

  apiApp.post<{ Body: { email: string } }>('/auth/email/otp/request', async (request, reply) => {
    const body = request.body as { email?: unknown } | undefined;
    if (!body || typeof body.email !== 'string' || body.email.trim() === '') {
      return reply.badRequest('email is required');
    }
    try {
      const res = await authService.requestEmailLoginOtp({
        email: body.email,
        ipAddress: clientIp(request, env.TRUSTED_PROXY_HOPS),
        deviceFp: request.headers['x-device-fingerprint'] as string | undefined,
      });
      // Send the OTP
      await emailClient.sendEmail({
        to: res.email,
        ...otpEmail({ code: res.otp, purpose: 'sign in to sencheq' }),
      });
      return { success: true, email: res.email, channel: res.channel, message: 'Verification code sent via email.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Too many requests') || msg.includes('Please wait')) {
        return reply.tooManyRequests(msg);
      }
      return reply.badRequest(msg);
    }
  });

  apiApp.post<{ Body: { email: string; otp: string; name?: string } }>('/auth/email/otp/verify', async (request, reply) => {
    const body = request.body as { email?: unknown; otp?: unknown; name?: unknown } | undefined;
    if (!body || typeof body.email !== 'string' || typeof body.otp !== 'string' || body.otp.trim() === '') {
      return reply.badRequest('email and otp are required');
    }
    try {
      const tokens = await authService.verifyEmailLoginOtp({
        email: body.email,
        otp: body.otp,
        name: typeof body.name === 'string' ? body.name : undefined,
      });
      return tokens;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.unauthorized(msg || 'verify failed');
    }
  });

  // Rotate Refresh Token -> Returns new Access Token + Rotating Refresh Token
  apiApp.post<{
    Body: {
      refreshToken: string;
    };
  }>('/auth/refresh', async (request, reply) => {
    const { refreshToken } = request.body;
    try {
      const newTokens = await authService.refreshAccessToken(refreshToken);
      return newTokens;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.unauthorized(msg);
    }
  });
  registerChequeRoutes({
    app: apiApp,
    pool,
    env,
    authService,
    emailOtpService,
    emailClient,
    fundingPublicKey: chain?.fundingPublicKey,
    chainClient: chain?.client,
    chainEnabled: !!chain,
    settlementPublicKey: env.SETTLEMENT_ACCOUNT_PUBLIC,
    cctpAdapter,
  });
  // Lets an operator confirm TRUSTED_PROXY_HOPS: `seenAs` must be their own public address.
  apiApp.get('/admin/client-ip', async (request, reply) => {
    const header = request.headers.authorization ?? '';
    if (!env.ADMIN_API_TOKEN || !header.startsWith('Bearer ') || !safeEqual(header.slice(7), env.ADMIN_API_TOKEN)) {
      return reply.unauthorized('Invalid admin token.');
    }
    return {
      seenAs: clientIp(request, env.TRUSTED_PROXY_HOPS),
      forwardedFor: request.headers['x-forwarded-for'] ?? null,
      socket: request.ip,
      trustedProxyHops: env.TRUSTED_PROXY_HOPS,
    };
  });
  registerGiveawayRoutes({ app: apiApp, pool, env, chainClient: chain?.client, emailOtpService, emailClient, cctpAdapter });
  registerPayrollRoutes({ app: apiApp, pool, authService, appUrl: env.NEXT_PUBLIC_APP_URL });
  registerOrganizationRoutes({ app: apiApp, pool, authService, appUrl: env.NEXT_PUBLIC_APP_URL });
  registerEnterprisePayrollRoutes({ app: apiApp, pool, authService, appUrl: env.NEXT_PUBLIC_APP_URL });
  registerRecurringRoutes({ app: apiApp, pool, authService, appUrl: env.NEXT_PUBLIC_APP_URL });
  registerEmployeeRoutes({ app: apiApp, pool, authService, appUrl: env.NEXT_PUBLIC_APP_URL });
  registerAdminRoutes({ app: apiApp, pool, token: env.ADMIN_API_TOKEN, feeBps: env.FEE_BPS, feeTreasury: env.FEE_TREASURY_ADDRESS, emailClient, appUrl: env.NEXT_PUBLIC_APP_URL });
  }, { prefix: '/api' });

  return {
    app,
    env,
    outboxWorker,
    emailOtpService,
    emailClient,
    outboundEmail,
    authService,
  };
}

async function start() {
  try {
    const { app, env } = await buildApp();
    const address = await app.listen({ port: env.PORT, host: env.HOST });
    logger.info(`🚀 Cheque API server running at ${address} on ${env.STELLAR_NETWORK}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to start API server: ${msg}`);
    process.exit(1);
  }
}

export interface AppBundle {
  app: FastifyInstance;
  env: ReturnType<typeof loadEnv>;
  outboxWorker: ReturnType<typeof createOutboxWorker>;
  emailOtpService: InstanceType<typeof OtpService>;
  emailClient: EmailClient;
  outboundEmail: { to: string; subject: string; text: string }[];
  authService: SenderAuthService;
}

let cachedBundle: Promise<AppBundle> | undefined;

/** Builds the app once per serverless instance and reuses it across invocations. */
function getAppBundle(): Promise<AppBundle> {
  cachedBundle ??= buildApp() as Promise<AppBundle>;
  return cachedBundle;
}

/**
 * Vercel Functions entrypoint (service `api`, entrypoint `src/app.ts`).
 * Feeds the raw Node request/response into the Fastify instance.
 */
export default async function vercelHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const bundle = await getAppBundle();
  await bundle.app.ready();
  bundle.app.server.emit('request', req, res);
}
