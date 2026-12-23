import { describe, expect, it } from 'bun:test';
import { isSafeToFetch } from './ssrf.guard.ts';

describe('isSafeToFetch', () => {
  it.each([
    'http://100.93.154.78/', // Tailscale/CGNAT
    'http://100.64.0.1/',
    'http://100.127.255.255/',
    'http://127.0.0.1:3000/bills',
    'http://10.0.0.5/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/',
    'http://198.18.0.1/',
    'http://224.0.0.1/',
    'http://255.255.255.255/',
    'http://[::1]/',
    'http://[::]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:100.93.154.78]/',
    'http://[fd7a:115c:a1e0::1]/', // Tailscale IPv6
    'http://[fe80::1]/',
    'http://localhost/',
    'http://foo.localhost/',
    'http://machine.tail1234.ts.net/',
    'file:///etc/passwd',
    'not a url',
  ])('blocks %s', async (url) => {
    expect(await isSafeToFetch(url)).toBe(false);
  });

  it.each(['http://8.8.8.8/', 'https://1.1.1.1/', 'http://100.63.255.255/', 'http://100.128.0.1/', 'http://[2606:4700::1111]/'])(
    'allows public address %s',
    async (url) => {
      expect(await isSafeToFetch(url)).toBe(true);
    },
  );
});
