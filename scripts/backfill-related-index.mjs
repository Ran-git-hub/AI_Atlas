// One-off backfill of AI_Atlas_Related_Index before the first deploy that reads it.
//
// Loads the published use cases exactly as getUseCasesCatalogRows({ publishedOnly: true })
// in lib/data.ts does, computes each case's related ids and card hash with
// lib/related-index.ts, and (only with --write) stores them.
//
//   node scripts/backfill-related-index.mjs [--out rows.json]          dry run, no writes
//   node scripts/backfill-related-index.mjs --write [--out rows.json]  upsert + prune
//
// Needs Ran's approval before --write. Running it again is safe: it upserts by
// use_case_id and deletes only rows whose case is no longer in the computed set.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createClient } from "@supabase/supabase-js"
import { createJiti } from "jiti"

const ROOT = path.join(import.meta.dirname, "..")
const PAGE_SIZE = 1000
const BATCH_SIZE = 500

const args = process.argv.slice(2)
const WRITE = args.includes("--write")
const outIndex = args.indexOf("--out")
const OUT = outIndex >= 0 ? args[outIndex + 1] : null
if (outIndex >= 0 && !OUT) {
  console.error("--out needs a file path")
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
const url = env.NEXT_PUBLIC_SUPABASE_URL
const key = env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local")
  process.exit(1)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })

const jiti = createJiti(import.meta.url, { alias: { "@": ROOT } })
const { computeRelatedIndexRows } = await jiti.import(path.join(ROOT, "lib/related-index.ts"))

// Mirrors fetchAllRows in lib/data.ts.
async function fetchAllRows(table, { select, orderBy, eq }) {
  const rows = []
  for (let from = 0; from < 100000; from += PAGE_SIZE) {
    let query = supabase.from(table).select(select)
    for (const column of orderBy) query = query.order(column)
    if (eq) query = query.eq(eq[0], eq[1])
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE_SIZE) break
  }
  return rows
}

// Same as USE_CASES_ROW_SELECT in lib/data.ts.
const USE_CASES_ROW_SELECT =
  'id,company_id,type,title,summary,industry,continent,country,city,latitude,longitude,status,created_at,"URL"'

const isStatus = (status, expected) =>
  String(status ?? "").trim().toLowerCase() === expected
const str = (v) => (v === null || v === undefined ? null : String(v))

const [companies, useCases] = await Promise.all([
  fetchAllRows("AI_Atlas_Companies", { select: "id, name, status", orderBy: ["name", "id"] }),
  fetchAllRows("AI_Atlas_Use_Cases", {
    select: USE_CASES_ROW_SELECT,
    orderBy: ["id"],
    eq: ["status", "published"],
  }),
])

// buildCompanyNameById: archived companies skipped, names trimmed.
const companyNameById = new Map()
for (const c of companies) {
  if (c.id === null || c.id === undefined) continue
  if (isStatus(c.status, "archived")) continue
  companyNameById.set(String(c.id), c.name === null || c.name === undefined ? "" : String(c.name).trim())
}

// rowToUseCaseCatalogRow with includeArchived: false, publishedOnly: true,
// restricted to the fields the related algorithm and the card hash read.
const catalogRows = []
for (const row of useCases) {
  const id = row.id
  if (id === null || id === undefined || id === "") continue
  if (isStatus(row.status, "archived")) continue
  if (!isStatus(row.status, "published")) continue
  const companyId = str(row.company_id)
  const companyName =
    str(row.company_name)?.trim() ||
    (companyId ? companyNameById.get(companyId)?.trim() : "") ||
    null
  catalogRows.push({
    id: String(id),
    company_id: companyId,
    status: str(row.status),
    title: str(row.title),
    name: null,
    description: str(row.summary),
    sector: null,
    industry: str(row.industry),
    city: str(row.city),
    country: str(row.country),
    location: null,
    company_name: companyName,
    website_url: null,
    reference_url: null,
    url: str(row.URL),
    image_url: null,
    created_at: str(row.created_at),
    updated_at: null,
  })
}

const computed = computeRelatedIndexRows(catalogRows)
const empty = computed.filter((r) => r.related_ids.length === 0).length
console.log(`mode: ${WRITE ? "WRITE" : "dry run"}`)
console.log(`rows computed: ${computed.length}`)
console.log(`rows with empty related_ids: ${empty}`)

if (OUT) {
  writeFileSync(OUT, JSON.stringify(computed, null, 2))
  console.log(`wrote computed rows to ${OUT}`)
}

if (!WRITE) {
  console.log("dry run: nothing written to the database (pass --write to store)")
  process.exit(0)
}

const computedAt = new Date().toISOString()
let upserted = 0
for (let i = 0; i < computed.length; i += BATCH_SIZE) {
  const batch = computed.slice(i, i + BATCH_SIZE).map((r) => ({ ...r, computed_at: computedAt }))
  const { error } = await supabase
    .from("AI_Atlas_Related_Index")
    .upsert(batch, { onConflict: "use_case_id" })
  if (error) throw error
  upserted += batch.length
}

const keep = new Set(computed.map((r) => r.use_case_id))
const existing = await fetchAllRows("AI_Atlas_Related_Index", {
  select: "use_case_id",
  orderBy: ["use_case_id"],
})
const stale = existing.map((r) => r.use_case_id).filter((id) => !keep.has(id))
for (let i = 0; i < stale.length; i += BATCH_SIZE) {
  const { error } = await supabase
    .from("AI_Atlas_Related_Index")
    .delete()
    .in("use_case_id", stale.slice(i, i + BATCH_SIZE))
  if (error) throw error
}
console.log(`upserted: ${upserted}`)
console.log(`deleted stale: ${stale.length}`)
