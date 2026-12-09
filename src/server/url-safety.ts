import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { DomainError } from "@/domain/errors";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1?\]?$/,
  /^\[?::ffff:/i,
  /^\[?fc/i,
  /^\[?fd/i,
  /^\[?fe80:/i,
];

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number.parseInt(segment, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a = 0, b = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (parts[2] ?? 0) === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6Groups(rawIp: string): number[] | null {
  let addr = rawIp.trim().toLowerCase();
  if (!addr) {
    return null;
  }

  // Handle trailing embedded IPv4 dotted quad (e.g. ::ffff:127.0.0.1 or 64:ff9b::169.254.169.254)
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const ipv4Part = addr.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) {
      return null;
    }
    const octets = ipv4Part.split(".").map((segment) => Number.parseInt(segment, 10));
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return null;
    }
    const hiHex = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
    const loHex = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hiHex}:${loHex}`;
  }

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegmentList = (segmentStr: string): number[] | null => {
    if (!segmentStr) {
      return [];
    }
    const items = segmentStr.split(":");
    const parsed: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/i.test(item)) {
        return null;
      }
      parsed.push(Number.parseInt(item, 16));
    }
    return parsed;
  };

  if (doubleColonParts.length === 2) {
    const left = parseSegmentList(doubleColonParts[0] ?? "");
    const right = parseSegmentList(doubleColonParts[1] ?? "");
    if (!left || !right) {
      return null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
      return null;
    }
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const full = parseSegmentList(addr);
  return full && full.length === 8 ? full : null;
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateIpAddress(rawIp: string): boolean {
  const ip =
    rawIp
      .trim()
      .replace(/^\[|\]$/g, "")
      .split("%")[0]
      ?.toLowerCase() ?? "";
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateIpv4(ip);
  }
  if (version === 6) {
    const g = parseIpv6Groups(ip);
    if (!g) {
      return true;
    }

    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
    const allZeroPrefix6 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;

    // ::/128 (unspecified) and ::1/128 (loopback)
    if (allZeroPrefix6 && g6 === 0 && (g7 === 0 || g7 === 1)) {
      return true;
    }
    // ::/96 (IPv4-compatible IPv6)
    if (allZeroPrefix6) {
      return isPrivateIpv4(groupsToIpv4(g6, g7));
    }
    // ::ffff:0:0/96 (IPv4-mapped)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      return isPrivateIpv4(groupsToIpv4(g6, g7));
    }
    // ::ffff:0:0:0/96 (IPv4-translated SIIT)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
      return isPrivateIpv4(groupsToIpv4(g6, g7));
    }
    // 64:ff9b::/96 (NAT64 well-known) and 64:ff9b:1::/48 (NAT64 local-use)
    if (g0 === 0x0064 && g1 === 0xff9b) {
      if (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
        return isPrivateIpv4(groupsToIpv4(g6, g7));
      }
      if (g2 === 1) {
        return true;
      }
    }
    // 100::/64 (discard-only)
    if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
      return true;
    }
    // 2001:db8::/32 (documentation)
    if (g0 === 0x2001 && g1 === 0x0db8) {
      return true;
    }
    // 2002::/16 (6to4 — embeds IPv4 in g1:g2)
    if (g0 === 0x2002) {
      return isPrivateIpv4(groupsToIpv4(g1, g2));
    }
    // fc00::/7 (unique local), fe80::/10 (link-local), fec0::/10 (deprecated site-local), ff00::/8 (multicast)
    if ((g0 & 0xfe00) === 0xfc00) return true;
    if ((g0 & 0xffc0) === 0xfe80) return true;
    if ((g0 & 0xffc0) === 0xfec0) return true;
    if ((g0 & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

export async function assertPublicHostnameResolvesSafely(
  hostname: string,
  lookupImpl: typeof lookup = lookup,
  label = "La URL del cartel",
): Promise<void> {
  const cleanHost = hostname
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (!cleanHost) {
    throw new DomainError(`${label} no es válida`);
  }
  if (isIP(cleanHost) !== 0) {
    if (isPrivateIpAddress(cleanHost)) {
      throw new DomainError(`${label} no puede apuntar a direcciones privadas o locales`);
    }
    return;
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookupImpl(cleanHost, { all: true });
  } catch {
    throw new DomainError(
      `No se pudo resolver el dominio de ${label.toLowerCase()} de forma segura`,
    );
  }

  if (records.length === 0 || records.some((record) => isPrivateIpAddress(record.address))) {
    throw new DomainError(`${label} no puede apuntar a direcciones privadas o locales`);
  }
}

const ALLOWED_WEB_PORTS = new Set(["", "80", "443"]);

export function validatePublicHttpUrl(rawUrl: string, label = "La URL del cartel"): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new DomainError(`${label} no es válida`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new DomainError(`${label} debe usar http:// o https://`);
  }

  if (parsed.username || parsed.password) {
    throw new DomainError(`${label} no puede incluir credenciales`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    !hostname ||
    PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(hostname)) ||
    isPrivateIpAddress(hostname)
  ) {
    throw new DomainError(`${label} no puede apuntar a direcciones privadas o locales`);
  }

  if (!ALLOWED_WEB_PORTS.has(parsed.port)) {
    throw new DomainError(`${label} solo puede usar puertos web estándar (80/443)`);
  }

  return parsed;
}
