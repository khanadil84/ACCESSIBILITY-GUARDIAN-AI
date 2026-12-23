import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";

export interface NetworkPolicyEnvironment {
  NODE_ENV?: string;
  AG_LOCAL_DEMO_ORIGINS?: string;
}

export interface AuthorizedTarget {
  url: URL;
  origin: string;
  pinnedAddress: string;
  localDemo: boolean;
  chromiumArgs: string[];
}

export type HostLookup = (hostname: string) => Promise<Array<{
  address: string;
  family: number;
}>>;

const blockedV4 = new BlockList();
for (const [range, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
] as const) {
  blockedV4.addSubnet(range, prefix, "ipv4");
}

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [range, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2001:20::", 28],
  ["2002::", 16]
] as const) {
  blockedV6.addSubnet(range, prefix, "ipv6");
}

function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blockedV4.check(address, "ipv4");
  if (family !== 6) return true;

  const normalized = address.toLowerCase();
  if (normalized.startsWith("::ffff:")) return true;
  return !globalV6.check(address, "ipv6") || blockedV6.check(address, "ipv6");
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function isLoopbackHost(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  return host === "::1";
}

function isReservedHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  return host === "metadata" || host === "metadata.google.internal" ||
    host.endsWith(".internal") || host.endsWith(".localhost") ||
    host.endsWith(".local") || host.endsWith(".home.arpa");
}

function configuredLocalOrigins(environment: NetworkPolicyEnvironment): Set<string> {
  const origins = new Set<string>();
  if (environment.NODE_ENV !== "development") return origins;

  for (const raw of (environment.AG_LOCAL_DEMO_ORIGINS ?? "").split(",")) {
    const value = raw.trim();
    if (!value) continue;

    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "http:" || !isLoopbackHost(parsed.hostname) ||
          !parsed.port || parsed.username || parsed.password ||
          parsed.pathname !== "/" || parsed.search || parsed.hash) {
        continue;
      }
      origins.add(parsed.origin);
    } catch {
      continue;
    }
  }
  return origins;
}

export function isAllowedBrowserRequest(requestUrl: string, allowedOrigin: string): boolean {
  try {
    const request = new URL(requestUrl);
    return (request.protocol === "http:" || request.protocol === "https:") &&
      !request.username && !request.password && request.origin === allowedOrigin;
  } catch {
    return false;
  }
}

export async function authorizeScanTarget(
  targetUrl: string,
  environment: NetworkPolicyEnvironment = process.env,
  hostLookup: HostLookup = async hostname =>
    lookup(hostname, { all: true, verbatim: true })
): Promise<AuthorizedTarget> {
  let url: URL;
  try {
    url = new URL(targetUrl);
  } catch {
    throw new Error("Scan target must be a valid HTTP or HTTPS URL.");
  }

  if ((url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username || url.password) {
    throw new Error("Scan target must use HTTP or HTTPS without embedded credentials.");
  }

  const hostname = normalizeHostname(url.hostname);
  if (isReservedHostname(hostname)) {
    throw new Error("Reserved and cloud metadata destinations are not allowed.");
  }

  const localDemo = configuredLocalOrigins(environment).has(url.origin) &&
    isLoopbackHost(hostname);
  let addresses: Array<{ address: string; family: number }>;

  if (localDemo) {
    const family = isIP(hostname);
    const pinnedAddress = family === 6 ? "::1" : "127.0.0.1";
    addresses = [{ address: pinnedAddress, family: family || 4 }];
  } else if (isIP(hostname)) {
    addresses = [{ address: hostname, family: isIP(hostname) }];
  } else {
    try {
      addresses = await hostLookup(hostname);
    } catch {
      throw new Error("Scan target DNS lookup failed.");
    }
  }

  if (addresses.length === 0 ||
      (!localDemo && addresses.some(result => isBlockedAddress(result.address)))) {
    throw new Error("Scan target resolves to a private, reserved, or link-local address.");
  }

  const pinnedAddress = addresses[0].address;
  const chromiumArgs = isIP(hostname)
    ? ["--no-proxy-server"]
    : [
        "--no-proxy-server",
        `--host-resolver-rules=MAP ${hostname} ${pinnedAddress}`
      ];

  return { url, origin: url.origin, pinnedAddress, localDemo, chromiumArgs };
}
