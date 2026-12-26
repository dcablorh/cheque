import type { Env } from '@cheque/shared';
import type { FastifyRequest } from 'fastify';

export function localTestnet(env: Env, req: FastifyRequest) {
  const origin = req.headers.origin;
  return process.env.LOCAL_TESTNET_INBOX === 'true' && env.NODE_ENV === 'development' &&
    !env.EMAIL_API_KEY && env.HOST === '127.0.0.1' &&
    env.STELLAR_NETWORK === 'TESTNET' && env.STELLAR_NETWORK_PASSPHRASE === 'Test SDF Network ; September 2015' &&
    env.STELLAR_SOROBAN_RPC_URL === 'https://soroban-testnet.stellar.org' &&
    req.raw.socket.remoteAddress === '127.0.0.1' &&
    ['127.0.0.1:' + env.PORT, 'localhost:' + env.PORT].includes(req.headers.host ?? '') &&
    (!origin || ['http://localhost:3100', 'http://127.0.0.1:3100'].includes(origin));
}
