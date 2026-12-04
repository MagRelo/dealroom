/**
 * Agent webhook URLs. https only, and every resolved address has to be public.
 * The caller connects to those addresses. A later lookup can be a different
 * answer, so delivery must not resolve the name again. A lookup failure is a refusal.
 */
import { type LookupOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type AddressLookup = (hostname: string) => Promise<string[]>;

export type PublicEndpoint = {
  href: string;
  addresses: readonly string[];
};

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void;

export async function defaultAddressLookup(hostname: string): Promise<string[]> {
  const found = await lookup(hostname, { all: true, verbatim: true });
  return found.map((item) => item.address);
}

export async function resolvePublicEndpoint(value: unknown, resolve: AddressLookup): Promise<PublicEndpoint | null> {
  if (typeof value !== "string" || value.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host.length === 0 || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  const addresses = isIP(host) !== 0 ? [host] : await resolve(host).catch(() => []);
  if (addresses.length === 0 || addresses.some(isBlockedAddress)) return null;
  return { href: url.href, addresses };
}

export async function publicEndpointUrl(value: unknown, resolve: AddressLookup): Promise<string | null> {
  const endpoint = await resolvePublicEndpoint(value, resolve);
  return endpoint?.href ?? null;
}

/** Connect to the addresses already checked. The hostname argument is ignored. */
export function pinnedLookup(addresses: readonly string[]) {
  return (_hostname: string, options: LookupOptions, callback: LookupCallback) => {
    const requested = options.family;
    const usable = addresses.filter((address) => {
      const family = address.includes(":") ? 6 : 4;
      return requested === undefined || requested === 0 || requested === family;
    });
    const records = usable.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
    const first = records[0];
    if (!first) {
      const fail = callback as (err: NodeJS.ErrnoException) => void;
      fail(Object.assign(new Error("no public address"), { code: "ENOTFOUND" }));
      return;
    }
    if (options.all) {
      callback(null, records);
      return;
    }
    callback(null, first.address, first.family);
  };
}

export function isBlockedAddress(address: string): boolean {
  const v4 = parseV4(address);
  if (v4) return blockedV4(v4);
  const v6 = parseV6(address);
  if (!v6) return true;
  if (unspecified(v6) || loopback(v6) || linkLocal(v6) || uniqueLocal(v6) || multicastV6(v6)) return true;
  const embedded = embeddedV4(v6);
  if (embedded) return blockedV4(embedded);
  return false;
}

function blockedV4(parts: readonly number[]): boolean {
  const a = parts[0];
  const b = parts[1];
  if (a === undefined || b === undefined) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224 && a <= 239) return true;
  return false;
}

function parseV4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return numbers;
}

function parseV6(address: string): Uint8Array | null {
  const zone = address.toLowerCase().split("%")[0] ?? "";
  let head = zone;
  let tail: number[] | null = null;
  const lastColon = zone.lastIndexOf(":");
  const dotted = lastColon >= 0 ? zone.slice(lastColon + 1) : "";
  if (dotted.includes(".")) {
    tail = parseV4(dotted);
    if (!tail) return null;
    head = zone.slice(0, lastColon);
  }
  const halves = head.split("::");
  if (halves.length > 2) return null;
  const left = hextets(halves[0] ?? "");
  const right = halves.length === 2 ? hextets(halves[1] ?? "") : [];
  if (!left || !right) return null;
  const tailGroups = tail ? 2 : 0;
  const missing = 8 - left.length - right.length - tailGroups;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const groups = [...left, ...Array(halves.length === 2 ? missing : 0).fill(0), ...right];
  if (tail) groups.push((tail[0]! << 8) | tail[1]!, (tail[2]! << 8) | tail[3]!);
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  groups.forEach((group, index) => {
    bytes[index * 2] = (group >> 8) & 0xff;
    bytes[index * 2 + 1] = group & 0xff;
  });
  return bytes;
}

function hextets(side: string): number[] | null {
  if (side === "") return [];
  const parts = side.split(":");
  if (parts.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return parts.map((part) => Number.parseInt(part, 16));
}

function embeddedV4(bytes: Uint8Array): number[] | null {
  const mapped = bytes.subarray(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  const compatible = bytes.subarray(0, 12).every((byte) => byte === 0);
  const sixToFour = bytes[0] === 0x20 && bytes[1] === 0x02;
  const nat64 =
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes.subarray(4, 12).every((byte) => byte === 0);
  if (mapped || compatible) return [bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!];
  if (sixToFour) return [bytes[2]!, bytes[3]!, bytes[4]!, bytes[5]!];
  if (nat64) return [bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!];
  return null;
}

function unspecified(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === 0);
}

function loopback(bytes: Uint8Array): boolean {
  return bytes[15] === 1 && bytes.subarray(0, 15).every((byte) => byte === 0);
}

function linkLocal(bytes: Uint8Array): boolean {
  return bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80;
}

function uniqueLocal(bytes: Uint8Array): boolean {
  return (bytes[0]! & 0xfe) === 0xfc;
}

function multicastV6(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff;
}
