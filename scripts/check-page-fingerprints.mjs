// Read-only consistency check for the cached detail pages. Does NOT call
// /api/revalidate and writes nothing except the optional --json file; healing a
// mismatch is a later block.
//
// For each target it computes the expected fingerprint from the database with
// the uncached view builder (lib/data.ts, lib/data-hubs.ts), fetches the page,
// and compares it with <meta name="atlas-view"> in the HTML. Fetching from the
// CDN serves the cached page: a HIT does not re-render it, so a stale page shows
// up as a mismatch rather than being refreshed by the check.
//
//   node scripts/check-page-fingerprints.mjs [--base http://localhost:3001]
//     [--type case|industry|country|sector|blog|all] [--limit N] [--sample N]
//     [--id <case uuid | slug>] [--json out.json]
//
// Results: match, mismatch, missing-meta, http-<status>. Requests are sequential,
// 150 ms apart. Runs locally with .env.local.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createClient } from "@supabase/supabase-js"
import { createJiti } from "jiti"

const ROOT = path.join(import.meta.dirname, "..")
const PAGE_SIZE = 1000
const PAUSE_MS = 150
const TYPES = ["case", "industry", "country", "sector", "blog"]

const args = process.argv.slice(2)
function option(name) {
  const i = args.indexOf(name)
  if (i < 0) return null
  const value = args[i + 1]
  if (!value || value.startsWith("--")) {
    console.error(`${name} needs a value`)
    process.exit(1)
  }
  return value
}
const BASE = (option("--base") ?? "http://localhost:3001").replace(/\/+$/, "")
const TYPE = option("--type") ?? "all"
const LIMIT = option("--limit") ? Number(option("--limit")) : null
const SAMPLE = option("--sample") ? Number(option("--sample")) : null
const ONLY_ID = option("--id")
const JSON_OUT = option("--json")
if (TYPE !== "all" && !TYPES.includes(TYPE)) {
  console.error(`--type must be one of ${TYPES.join(", ")}, all`)
  process.exit(1)
}

function readEnv(file) {
  const env = {}
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!m) continue
    let value = m[2]
    if (/^(".*"|'.*')$/.test(value)) value = value.slice(1, -1)
    env[m[1]] = value
  }
  return env
}

const env = readEnv(path.join(ROOT, ".env.local"))
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (!env[name]) {
    console.error(`${name} must be set in .env.local`)
    process.exit(1)
  }
  process.env[name] = env[name]
}
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})

const jiti = createJiti(import.meta.url, { alias: { "@": ROOT } })
const { viewFingerprint } = await jiti.import(path.join(ROOT, "lib/view-fingerprint.ts"))
const { buildUseCaseView, buildBlogPostCards, fetchPublishedTaxonomyCounts } = await jiti.import(
  path.join(ROOT, "lib/data.ts"),
)
const { buildIndustryView, buildCountryView, buildSectorView } = await jiti.import(
  path.join(ROOT, "lib/data-hubs.ts"),
)
const { SECTORS, slugifyTaxonomyValue } = await jiti.import(path.join(ROOT, "lib/data-industries.ts"))

async function fetchAllRows(table, select, filter) {
  const rows = []
  for (let from = 0; from < 100000; from += PAGE_SIZE) {
    let query = supabase.from(table).select(select).order("id")
    if (filter) query = filter(query)
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE_SIZE) break
  }
  return rows
}

// Same slug rule as taxaOf in lib/data-hubs.ts.
function taxonomySlugs(counts, field, emptyLabel) {
  const slugs = new Set()
  for (const c of counts) {
    const name = c[field]?.trim() || emptyLabel
    if (!name) continue
    const slug = slugifyTaxonomyValue(name)
    if (slug) slugs.add(slug)
  }
  return Array.from(slugs).sort()
}

const builders = {
  case: {
    path: (id) => `/use-cases/${encodeURIComponent(id)}`,
    tags: (id) => [`uc:${id}`],
    expected: async (id) => {
      const view = await buildUseCaseView(id)
      return view ? viewFingerprint(view) : null
    },
  },
  industry: {
    path: (slug) => `/industries/${encodeURIComponent(slug)}`,
    tags: (slug) => [`industry:${slug}`],
    expected: async (slug) => {
      const view = await buildIndustryView(slug)
      return view ? viewFingerprint(view) : null
    },
  },
  country: {
    path: (slug) => `/countries/${encodeURIComponent(slug)}`,
    tags: (slug) => [`country:${slug}`],
    expected: async (slug) => {
      const view = await buildCountryView(slug)
      return view ? viewFingerprint(view) : null
    },
  },
  sector: {
    path: (slug) => `/sectors/${encodeURIComponent(slug)}`,
    tags: (slug) => [`sector:${slug}`],
    expected: async (slug) => {
      const view = await buildSectorView(slug)
      return view ? viewFingerprint(view) : null
    },
  },
  blog: {
    path: (slug) => `/blog/${encodeURIComponent(slug)}`,
    tags: (slug) => [`blog-post:${slug}`],
    expected: null,
  },
}

const blogPosts = new Map()

async function enumerate(type) {
  if (type === "case") {
    const rows = await fetchAllRows("AI_Atlas_Use_Cases", "id", (q) => q.eq("status", "published"))
    return rows.map((r) => String(r.id))
  }
  if (type === "industry" || type === "country") {
    const counts = await fetchPublishedTaxonomyCounts()
    return type === "industry"
      ? taxonomySlugs(counts, "industry", "Uncategorized")
      : taxonomySlugs(counts, "country", null)
  }
  if (type === "sector") return SECTORS.map((s) => s.slug)
  const rows = await fetchAllRows("AI_Atlas_Blog_Posts", "id,slug,related_case_ids", (q) =>
    q.eq("post_kind", "article").eq("is_visible", true),
  )
  const slugs = []
  for (const r of rows) {
    const ids = (r.related_case_ids ?? []).map(String)
    if (ids.length === 0) continue
    blogPosts.set(r.slug, ids)
    slugs.push(r.slug)
  }
  return slugs.sort()
}

async function expectedFor(type, target) {
  if (type !== "blog") return builders[type].expected(target)
  const uniqueIds = Array.from(new Set(blogPosts.get(target).map((id) => id.trim()).filter(Boolean)))
  return viewFingerprint(await buildBlogPostCards(uniqueIds))
}

function shuffle(items) {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const META_RE = /<meta\b[^>]*>/gi
function extractFingerprints(html) {
  const found = []
  for (const tag of html.match(META_RE) ?? []) {
    if (!/\bname=["']atlas-view["']/i.test(tag)) continue
    const m = tag.match(/\bcontent=["']([^"']*)["']/i)
    if (m) found.push(m[1])
  }
  return found
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const types = TYPE === "all" ? TYPES : [TYPE]
const results = []
const summary = {}

for (const type of types) {
  let targets = await enumerate(type)
  if (ONLY_ID) targets = targets.filter((t) => t === ONLY_ID)
  if (SAMPLE !== null) targets = shuffle(targets).slice(0, SAMPLE)
  if (LIMIT !== null) targets = targets.slice(0, LIMIT)
  summary[type] = { total: targets.length, match: 0, mismatch: 0, "missing-meta": 0, other: 0 }
  console.log(`${type}: checking ${targets.length}`)

  for (const target of targets) {
    const entry = { type, target, url: BASE + builders[type].path(target) }
    try {
      const expected = await expectedFor(type, target)
      entry.expected = expected
      const response = await fetch(entry.url, { redirect: "manual" })
      entry.status = response.status
      if (response.status !== 200) {
        entry.result = `http-${response.status}`
        await response.arrayBuffer()
      } else {
        const found = extractFingerprints(await response.text())
        entry.actual = found[0] ?? null
        if (found.length === 0) entry.result = "missing-meta"
        else if (found.length > 1) entry.result = "mismatch"
        else entry.result = expected !== null && found[0] === expected ? "match" : "mismatch"
      }
    } catch (error) {
      entry.result = "error"
      entry.error = String(error?.message ?? error)
    }
    if (entry.result === "mismatch") entry.purgeTags = builders[type].tags(target)
    const s = summary[type]
    if (s[entry.result] !== undefined) s[entry.result] += 1
    else s.other += 1
    if (entry.result !== "match") s[entry.result] = s[entry.result] ?? 0
    results.push(entry)
    await sleep(PAUSE_MS)
  }
}

console.log("\nSummary")
for (const type of types) {
  const { total, match, mismatch, "missing-meta": missing, other } = summary[type]
  console.log(`  ${type}: total ${total}, match ${match}, mismatch ${mismatch}, missing-meta ${missing}, other ${other}`)
}
const others = results.filter((r) => !["match", "mismatch", "missing-meta"].includes(r.result))
for (const r of others) console.log(`  ${r.result}: ${r.url}${r.error ? ` (${r.error})` : ""}`)

const mismatches = results.filter((r) => r.result === "mismatch")
if (mismatches.length > 0) {
  console.log("\nMismatches (purge tags)")
  for (const r of mismatches) {
    console.log(`  mismatch ${r.url} expected ${r.expected} got ${r.actual} -> ${r.purgeTags.join(", ")}`)
  }
}

if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, checkedAt: new Date().toISOString(), summary, results }, null, 2))
  console.log(`\nwrote ${JSON_OUT}`)
}
