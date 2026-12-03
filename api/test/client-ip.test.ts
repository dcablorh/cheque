import { describe, it, expect } from 'vitest';
import { clientIp } from '../src/client-ip.js';

const req = (xff?: string) => ({ ip: '10.0.0.1', headers: xff ? { 'x-forwarded-for': xff } : {} });

describe('client address behind a proxy', () => {
  it('uses the entry the trusted proxy appended, ignoring forged earlier ones', () => {
    expect(clientIp(req('6.6.6.6, 203.0.113.7'), 1)).toBe('203.0.113.7');
    expect(clientIp(req('6.6.6.6, 203.0.113.7, 172.16.0.2'), 2)).toBe('203.0.113.7');
  });
  it('falls back to the socket address', () => {
    expect(clientIp(req(), 1)).toBe('10.0.0.1');
    expect(clientIp(req('6.6.6.6'), 0)).toBe('10.0.0.1');
    expect(clientIp(req('203.0.113.7'), 3)).toBe('203.0.113.7');
  });
});
