import { NextResponse, type NextRequest } from "next/server"
import { revalidateTag } from "next/cache"
import { CACHE_TAGS, CACHE_TAG_LIFE, type CacheTag } from "@/lib/cache-tags"
import { processCacheEvents } from "@/lib/process-cache-events"

export const dynamic = "force-dynamic"

/**
 * Lets the daily pipeline drop caches after it writes.
 *
 * The pipeline inserts straight into Supabase, so it never passes through the
 * app and cannot call revalidateTag itself. Without this endpoint the caches
 * behind it would sit for a full day, which is the price of the 24h fallback
 * that keeps ISR writes down.
 *
 * POST /api/revalidate
 *   Authorization: Bearer <REVALIDATE_SECRET>
 *   { "tags": ["catalog", "uc:<id>"] }   // drop these tags
 *   { "all": true }                      // drop every top-level tag (emergency)
 *   { "process": "events" }              // expand queued change events into tags
 * An empty or unrecognised body is rejected so it can never purge everything.
 */
const VALID_TAGS = new Set<string>(Object.values(CACHE_TAGS))
const TAG_PATTERNS = [
  /^uc:[0-9a-f-]{36}$/,
  /^(industry|country|sector):[a-z0-9-]{1,120}$/,
  /^blog-post:[a-z0-9-]{1,200}$/,
]

function isValidTag(tag: string): boolean {
  return VALID_TAGS.has(tag) || TAG_PATTERNS.some((re) => re.test(tag))
}

function authorized(request: NextRequest): boolean {
  const secret = process.env.REVALIDATE_SECRET
  if (!secret) return false

  const header = request.headers.get("authorization") ?? ""
  const provided = header.startsWith("Bearer ") ? header.slice(7) : ""
  if (provided.length !== secret.length) return false

  // Constant-time compare so a wrong secret cannot be found byte by byte.
  let diff = 0
  for (let i = 0; i < secret.length; i += 1) {
    diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i)
  }
  return diff === 0
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }

  let body: { tags?: unknown; all?: unknown; process?: unknown }
  try {
    const parsed = await request.json()
    body = parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    body = {}
  }

  if (body.process === "events") {
    try {
      const result = await processCacheEvents()
      return NextResponse.json({ ok: true, ...result })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error("[revalidate] process events failed:", message)
      return NextResponse.json({ ok: false, error: message }, { status: 500 })
    }
  }

  if (body.all === true) {
    const tags = Object.values(CACHE_TAGS) as CacheTag[]
    for (const tag of tags) revalidateTag(tag, CACHE_TAG_LIFE)
    return NextResponse.json({ ok: true, revalidated: tags })
  }

  const requested = Array.isArray(body.tags) ? body.tags.map(String) : []
  if (requested.length === 0) {
    return NextResponse.json({ ok: false, error: "empty_request" }, { status: 400 })
  }

  const tags = requested.filter(isValidTag)
  const rejected = requested.filter((tag) => !isValidTag(tag))
  if (tags.length === 0) {
    return NextResponse.json({ ok: false, error: "no_valid_tags", rejected }, { status: 400 })
  }

  for (const tag of tags) revalidateTag(tag, CACHE_TAG_LIFE)

  return NextResponse.json({ ok: true, revalidated: tags, rejected })
}
