import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from './errors.js';

export type LookupAddress = {
  address: string;
  family: number;
};

export type DnsLookupFn = (hostname: string) => Promise<LookupAddress[]>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = ['.localhost', '.local', '.internal', '.arpa', '.home.arpa'];

function parseIpv4ToUint32(ip: string): number | null {
  if (net.isIPv4(ip) === false) return null;
  const parts = ip.split('.').map((octet) => Number.parseInt(octet, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  const [a = 0, b = 0, c = 0, d = 0] = parts;
  return (((a << 24) >>> 0) | ((b << 16) >>> 0) | ((c << 8) >>> 0) | (d >>> 0)) >>> 0;
}

function ipv4InCidr(ipUint32: number, baseIp: string, prefixBits: number): boolean {
  const base = parseIpv4ToUint32(baseIp);
  if (base === null) return false;
  const mask = prefixBits === 0 ? 0 : (~0 << (32 - prefixBits)) >>> 0;
  return (ipUint32 & mask) === (base & mask);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const val = parseIpv4ToUint32(ip);
  if (val === null) return true;

  return (
    ipv4InCidr(val, '0.0.0.0', 8) || // "This" network
    ipv4InCidr(val, '10.0.0.0', 8) || // RFC1918 private
    ipv4InCidr(val, '100.64.0.0', 10) || // CGNAT
    ipv4InCidr(val, '127.0.0.0', 8) || // Loopback
    ipv4InCidr(val, '169.254.0.0', 16) || // Link-local & AWS/GCP/Azure IMDS
    ipv4InCidr(val, '172.16.0.0', 12) || // RFC1918 private
    ipv4InCidr(val, '192.0.0.0', 24) || // IETF protocol assignments
    ipv4InCidr(val, '192.0.2.0', 24) || // TEST-NET-1
    ipv4InCidr(val, '192.88.99.0', 24) || // 6to4 relay
    ipv4InCidr(val, '192.168.0.0', 16) || // RFC1918 private
    ipv4InCidr(val, '198.18.0.0', 15) || // Benchmarking
    ipv4InCidr(val, '198.51.100.0', 24) || // TEST-NET-2
    ipv4InCidr(val, '203.0.113.0', 24) || // TEST-NET-3
    ipv4InCidr(val, '224.0.0.0', 4) || // Multicast
    ipv4InCidr(val, '240.0.0.0', 4) // Reserved / broadcast
  );
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const zoneIndex = ip.indexOf('%');
  const cleanIp = zoneIndex >= 0 ? ip.slice(0, zoneIndex) : ip;

  if (net.isIPv4(cleanIp)) {
    return isPrivateOrReservedIpv4(cleanIp);
  }

  if (!net.isIPv6(cleanIp)) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:169.254.169.254
  if (cleanIp.startsWith('::ffff:')) {
    const mappedV4 = cleanIp.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIpv4(mappedV4);
    }
    // Dotted vs hex form of IPv4-mapped IPv6
    const hexGroups = mappedV4.split(':');
    if (hexGroups.length === 2) {
      const hi = Number.parseInt(hexGroups[0] ?? '', 16);
      const lo = Number.parseInt(hexGroups[1] ?? '', 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const reconstructed = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(reconstructed);
      }
    }
  }

  // Expand loopback / unspecified / ULA (fc00::/7) / link-local (fe80::/10) / multicast (ff00::/8)
  if (cleanIp === '::' || cleanIp === '::1') {
    return true;
  }

  const firstHextetStr = cleanIp.split(':')[0] ?? '';
  const firstHextet = Number.parseInt(firstHextetStr || '0', 16);
  if (Number.isNaN(firstHextet)) {
    return true;
  }

  // fc00::/7 (Unique Local Address: fc00..fdff)
  if ((firstHextet & 0xfe00) === 0xfc00) {
    return true;
  }
  // fe80::/10 (Link-local: fe80..febf)
  if ((firstHextet & 0xffc0) === 0xfe80) {
    return true;
  }
  // ff00::/8 (Multicast)
  if ((firstHextet & 0xff00) === 0xff00) {
    return true;
  }
  // 2001:db8::/32 (Documentation range)
  if (cleanIp.startsWith('2001:db8:') || cleanIp.startsWith('2001:0db8:')) {
    return true;
  }

  return false;
}

const defaultLookup: DnsLookupFn = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));
};

export interface ValidateOutboundUrlOptions {
  requireHttps?: boolean;
  lookup?: DnsLookupFn;
}

/**
 * Normalizes and validates an outbound webhook/API base URL against SSRF vectors.
 */
export async function validateOutboundWebhookUrl(
  rawUrl: string,
  options: ValidateOutboundUrlOptions = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Webhook endpoint URL is not a valid URL.',
    });
  }

  const requireHttps = options.requireHttps ?? true;
  if (requireHttps && parsed.protocol !== 'https:') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Webhook integrations must use an HTTPS endpoint URL.',
    });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Only HTTP/HTTPS endpoint URLs are allowed.',
    });
  }

  if (parsed.username || parsed.password) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Endpoint URL must not embed credentials in the URL authority.',
    });
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Endpoint URL must include a valid hostname.',
    });
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `Blocked internal or reserved hostname: ${hostname}`,
    });
  }

  // Reject bare single-label internal hostnames (e.g. http://redis or https://postgres)
  const ipLiteral = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(ipLiteral) !== 0) {
    if (isPrivateOrReservedIp(ipLiteral)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Private, loopback, or link-local IP addresses are not permitted.',
      });
    }
    return parsed;
  }

  if (!hostname.includes('.')) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Single-label internal hostnames are not permitted.',
    });
  }

  const lookup = options.lookup ?? defaultLookup;
  let resolved: LookupAddress[];
  try {
    resolved = await lookup(hostname);
  } catch {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `Could not resolve hostname "${hostname}".`,
    });
  }

  if (resolved.length === 0) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `Hostname "${hostname}" did not resolve to any IP address.`,
    });
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Endpoint hostname resolved to a private, loopback, or metadata IP address.',
      });
    }
  }

  return parsed;
}
