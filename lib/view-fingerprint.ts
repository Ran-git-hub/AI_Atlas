import { createHash } from "node:crypto"

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item ?? null)).join(",")}]`
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`
  }
  return JSON.stringify(value)
}

/**
 * A short hash of what a detail page renders from, emitted as
 * `<meta name="atlas-view">` and recomputed by scripts/check-page-fingerprints.mjs.
 * The JSON round-trip gives the shape unstable_cache hands back (undefined
 * dropped, Dates as strings), so the page and the checker hash the same thing.
 */
export function viewFingerprint(view: unknown): string {
  const plain: unknown = JSON.parse(JSON.stringify(view))
  return `v1:${createHash("sha256").update(stableStringify(plain)).digest("hex").slice(0, 16)}`
}
