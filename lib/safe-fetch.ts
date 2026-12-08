import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

export const MAX_BODY_BYTES = 2 * 1024 * 1024

export class BodyTooLargeError extends Error {
  constructor() {
    super("response body too large")
  }
}

function parseIPv4(address: string): number[] | null {
  const parts = address.split(".")
  if (parts.length !== 4) return null
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN))
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null
}

function isPrivateIPv4(octets: number[]): boolean {
  const [a, b, c] = octets
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

/** Expands an IPv6 address to its eight 16-bit groups, or null if malformed. */
function parseIPv6(address: string): number[] | null {
  let text = address.toLowerCase().split("%")[0]
  const tail = text.lastIndexOf(":")
  const embedded = text.includes(".") ? parseIPv4(text.slice(tail + 1)) : null
  if (text.includes(".")) {
    if (!embedded) return null
    const high = ((embedded[0] << 8) | embedded[1]).toString(16)
    const low = ((embedded[2] << 8) | embedded[3]).toString(16)
    text = `${text.slice(0, tail + 1)}${high}:${low}`
  }

  const halves = text.split("::")
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(":") : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest]
  const values = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN))
  return values.length === 8 && values.every((n) => !Number.isNaN(n)) ? values : null
}

/**
 * True for any address a server-side fetch must not reach: loopback, private,
 * link-local (incl. the 169.254.169.254 metadata address), carrier-grade NAT,
 * unspecified, multicast and reserved ranges, and IPv6 forms that wrap one of
 * those IPv4 addresses. Anything that does not parse is refused.
 */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) {
    const octets = parseIPv4(address)
    return !octets || isPrivateIPv4(octets)
  }
  if (family === 6) {
    const groups = parseIPv6(address)
    if (!groups) return true
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups
    if (groups.every((g) => g === 0)) return true
    if (groups.slice(0, 7).every((g) => g === 0) && g7 === 1) return true
    if ((g0 & 0xfe00) === 0xfc00) return true
    if ((g0 & 0xffc0) === 0xfe80) return true
    if ((g0 & 0xff00) === 0xff00) return true
    const wrapsIPv4 =
      (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) ||
      (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    if (wrapsIPv4) {
      return isPrivateIPv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff])
    }
    return false
  }
  return true
}

/**
 * Resolves the hostname and refuses it if ANY returned address is private.
 * A DNS-rebinding race between this check and fetch's own resolution remains;
 * that is accepted.
 */
export async function resolvesToPublicAddresses(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, "")
  if (isIP(host)) return !isPrivateAddress(host)
  const addresses = await lookup(host, { all: true })
  return addresses.length > 0 && addresses.every(({ address }) => !isPrivateAddress(address))
}

/**
 * Reads at most `max` bytes of a response body. Over the limit it throws
 * BodyTooLargeError, or with `truncate` returns the first `max` bytes.
 */
export async function readBodyCapped(
  response: Response,
  max: number = MAX_BODY_BYTES,
  { truncate = false }: { truncate?: boolean } = {},
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"))
  if (!truncate && Number.isFinite(declared) && declared > max) {
    await response.body?.cancel()
    throw new BodyTooLargeError()
  }
  if (!response.body) return new Uint8Array(0)

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (total + value.length > max) {
      await reader.cancel()
      if (!truncate) throw new BodyTooLargeError()
      chunks.push(value.subarray(0, max - total))
      total = max
      break
    }
    chunks.push(value)
    total += value.length
  }

  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return body
}
