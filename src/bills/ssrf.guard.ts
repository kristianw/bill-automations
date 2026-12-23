import * as dns from 'node:dns/promises';
import * as net from 'node:net';

const BLOCKED_HOSTNAMES = new Set(['localhost']);

/** Non-public IPv4 ranges, as [network, prefix length]. */
const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT - also Tailscale tailnet addresses (100.x.y.z)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, includes cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, includes broadcast 255.255.255.255
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return parts.reduce((acc, p) => acc * 256 + p, 0);
}

function isPrivateIPv4(ip: string): boolean {
  const addr = ipv4ToInt(ip);
  if (addr === null) return true; // unparseable -> treat as unsafe
  return BLOCKED_IPV4_CIDRS.some(([network, prefix]) => {
    const size = 2 ** (32 - prefix);
    const start = ipv4ToInt(network)!;
    return addr >= start && addr < start + size;
  });
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true; // unspecified, loopback

  // IPv4-mapped/compatible (::ffff:127.0.0.1, ::ffff:7f00:1) - judge by the embedded IPv4.
  const mapped = lower.match(/^::(?:ffff:)?(?:0:)?(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateIPv4(mapped[1]);
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex?.[1] && mappedHex[2]) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIPv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }

  const firstHextet = parseInt(lower.split(':')[0] || '0', 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local (includes Tailscale fd7a:115c:a1e0::/48)
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (lower.startsWith('64:ff9b:')) return true; // NAT64 - can reach IPv4 internals
  if (lower.startsWith('2001:db8:')) return true; // documentation
  return false;
}

function isPrivateAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true;
}

/**
 * Blocks fetches to loopback/private/link-local/CGNAT addresses (including
 * cloud metadata endpoints like 169.254.169.254 and Tailscale tailnet
 * addresses in 100.64.0.0/10). Body links come from untrusted email content,
 * so without this a crafted "bill" email could get this server to fetch its
 * own internal network (SSRF) - e.g. a link claiming to be an invoice that
 * actually points at http://localhost:3000/admin, a cloud metadata service,
 * or another machine on the tailnet. Every redirect hop must be checked
 * individually, not just the first URL, since a public first hop can still
 * redirect somewhere internal.
 */
export async function isSafeToFetch(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  // URL keeps the brackets on IPv6 literals ("[::1]") and may keep a trailing dot.
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) return false;
  if (hostname.endsWith('.ts.net') || hostname.endsWith('.internal') || hostname.endsWith('.local')) return false;

  if (net.isIP(hostname)) return !isPrivateAddress(hostname);

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0) return false;
    return records.every((r) => !isPrivateAddress(r.address));
  } catch {
    return false; // can't resolve -> don't fetch
  }
}
