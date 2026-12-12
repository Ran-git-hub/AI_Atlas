import { cache } from "react"
import { CACHE_TAGS, DETAIL_REVALIDATE_SECONDS, blogPostTag, useCaseTag } from "@/lib/cache-tags"
import { relatedUseCasesFor } from "@/lib/related-use-cases"
import { unstable_cache } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import {
  Company,
  UseCaseCatalogRow,
  CompanyWithCoords,
  CITY_COORDINATES,
  USE_CASE_STATUSES,
  type UseCaseFieldEntry,
  type UseCaseStatus,
  UseCaseWithCoords,
} from "./types"
import { formatAtlasDate, formatAtlasDateTime } from "./format-date"

const NON_OFFICIAL_HOST_KEYWORDS = [
  "linkedin.com",
  "x.com",
  "twitter.com",
  "facebook.com",
  "instagram.com",
  "youtube.com",
  "tiktok.com",
  "wikipedia.org",
  "github.com",
]

function normalizeWebsiteUrl(url: string): string {
  const value = url.trim()
  if (!value) return ""
  if (/^https?:\/\//i.test(value)) return value
  return `https://${value}`
}

function extractHostname(url: string): string {
  const normalized = normalizeWebsiteUrl(url)
  try {
    return new URL(normalized).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function toRootUrl(url: string): string {
  const normalized = normalizeWebsiteUrl(url)
  try {
    const u = new URL(normalized)
    return `https://${u.hostname.toLowerCase()}`
  } catch {
    return normalized
  }
}

function isLikelyOfficialHostname(hostname: string): boolean {
  if (!hostname) return false
  return !NON_OFFICIAL_HOST_KEYWORDS.some((blocked) => hostname.includes(blocked))
}

function buildOfficialWebsiteByCompanyId(
  rows: Record<string, unknown>[] | null
): Map<string, string> {
  const countsByCompany = new Map<string, Map<string, number>>()

  for (const row of rows ?? []) {
    const companyId = row.company_id
    if (companyId === null || companyId === undefined || companyId === "") continue
    const id = String(companyId)
    const sources = [
      row.website_url,
      row.website,
      row.url,
      row.URL,         // actual DB column is uppercase
      row.reference_url,
      row.reference,
      row.source_url,
      row.link,
    ]

    for (const source of sources) {
      if (source === null || source === undefined) continue
      const raw = String(source).trim()
      if (!raw) continue
      const host = extractHostname(raw)
      if (!isLikelyOfficialHostname(host)) continue
      const root = toRootUrl(raw)
      const map = countsByCompany.get(id) ?? new Map<string, number>()
      map.set(root, (map.get(root) ?? 0) + 1)
      countsByCompany.set(id, map)
    }
  }

  const result = new Map<string, string>()
  for (const [companyId, domainCountMap] of countsByCompany.entries()) {
    let bestUrl = ""
    let bestCount = -1
    for (const [url, count] of domainCountMap.entries()) {
      if (count > bestCount) {
        bestUrl = url
        bestCount = count
      }
    }
    if (bestUrl) result.set(companyId, bestUrl)
  }
  return result
}

function withWebsiteFallback(company: Company, officialWebsiteById: Map<string, string>): Company {
  const website =
    company.website_url && company.website_url.trim()
      ? normalizeWebsiteUrl(company.website_url)
      : officialWebsiteById.get(company.id) ?? ""

  return {
    ...company,
    website_url: website,
  }
}

function isArchivedStatus(status: unknown): boolean {
  return String(status ?? "").trim().toLowerCase() === "archived"
}

function isPublishedStatus(status: unknown): boolean {
  return String(status ?? "").trim().toLowerCase() === "published"
}

export async function getAtlasStats(): Promise<{
  totalUseCases: number
  totalCompanies: number
  totalCountries: number
}> {
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const [
    { count: useCaseCount, error: ucErr },
    { count: companyCount, error: coErr },
    { data: companyRows, error: countryErr },
  ] = await Promise.all([
    supabase
      .from("AI_Atlas_Use_Cases")
      .select("*", { count: "exact", head: true })
      .eq("status", "published"),
    supabase
      .from("AI_Atlas_Companies")
      .select("*", { count: "exact", head: true })
      .eq("status", "published"),
    supabase
      .from("AI_Atlas_Companies")
      .select("headquarters_country")
      .eq("status", "published"),
  ])

  if (ucErr) console.error("Error counting use cases for OG image:", ucErr)
  if (coErr) console.error("Error counting companies for OG image:", coErr)
  if (countryErr) console.error("Error fetching countries for OG image:", countryErr)

  const countries = new Set<string>()
  for (const c of (companyRows ?? []) as { headquarters_country?: string | null }[]) {
    const country = c.headquarters_country?.trim()
    if (country) countries.add(country)
  }

  return {
    totalUseCases: useCaseCount ?? 0,
    totalCompanies: companyCount ?? 0,
    totalCountries: countries.size,
  }
}

export async function getCompanies(): Promise<Company[]> {
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const [companiesData, useCaseUrlRows] = await Promise.all([
    fetchAllCompanies<Company>(supabase, {
      select:
        "id,name,status,description,industry,website_url,logo_url,headquarters_country,city,created_at,latitude,longitude",
      publishedOnly: true,
    }),
    fetchAllUseCases(supabase, { select: "id, company_id, \"URL\"" }),
  ])

  const officialWebsiteById = buildOfficialWebsiteByCompanyId(useCaseUrlRows)
  // Published filter is now at the DB query level (publishedOnly in fetchAllCompanies).
  return companiesData.map((company) => withWebsiteFallback(company, officialWebsiteById))
}

export async function getCompaniesWithCoords(): Promise<CompanyWithCoords[]> {
  const companies = await getCompanies()
  
  return companies.map(company => {
    const raw = company as Company & {
      lat?: number | string | null
      lng?: number | string | null
      latitude?: number | string | null
      longitude?: number | string | null
    }
    const toFinite = (v: unknown): number | null => {
      if (v === null || v === undefined || v === "") return null
      const n = typeof v === "number" ? v : Number(v)
      return Number.isFinite(n) ? n : null
    }
    const dbLat = toFinite(raw.lat ?? raw.latitude)
    const dbLng = toFinite(raw.lng ?? raw.longitude)
    const mapped = CITY_COORDINATES[company.city] || null
    const lat = dbLat ?? mapped?.lat ?? 0
    const lng = dbLng ?? mapped?.lng ?? 0
    return {
      ...company,
      lat,
      lng
    }
  })
}

export const getCachedCompaniesWithCoords = unstable_cache(
  async () => getCompaniesWithCoords(),
  ["companies-with-coords-v1"],
  { revalidate: 86400, tags: [CACHE_TAGS.companies, CACHE_TAGS.catalog] },
)

export async function getCompanyById(id: string): Promise<Company | null> {
  const supabase = await createClient()
  
  const [companyResult, useCasesResult] = await Promise.all([
    supabase
      .from("AI_Atlas_Companies")
      .select("*")
      .eq("id", id)
      .single(),
    supabase
      .from("AI_Atlas_Use_Cases")
      .select("id, company_id, \"URL\"")
      .eq("company_id", id),
  ])
  const { data, error } = companyResult
  
  if (error) {
    console.error("Error fetching company:", error)
    return null
  }

  if (useCasesResult.error) {
    console.error("Error fetching use case URLs for company website:", useCasesResult.error)
  }
  
  const company = data as Company
  if (isArchivedStatus(company.status)) return null

  const officialWebsiteById = buildOfficialWebsiteByCompanyId(
    (useCasesResult.data ?? []) as Record<string, unknown>[]
  )
  return withWebsiteFallback(company, officialWebsiteById)
}

function snakeCaseToFieldLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

function formatUseCaseCell(v: unknown): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "string") return v.trim()
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : ""
  if (typeof v === "boolean") return v ? "Yes" : "No"
  if (typeof v === "object") {
    try {
      return JSON.stringify(v, null, 2)
    } catch {
      return String(v)
    }
  }
  return String(v).trim()
}

/** Detail panel: DB timestamps arrive as ISO strings; show a plain date. Fixed
  * locale + UTC so the server-rendered string matches on every client. */
function formatUseCaseDate(v: unknown): string {
  const raw = formatUseCaseCell(v)
  if (!raw) return ""
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return raw
  return formatAtlasDate(ts)
}

/** Detail panel: omit these columns (DB names, case-insensitive). */
const HIDDEN_USE_CASE_DETAIL_KEYS = new Set([
  "is_trending",
  "latitude",
  "longitude",
  "published_at",
  "status",
  "summary",
  "source_name",
  "confidence_score",
  "lat",
  "lng",
])

function normalizeUseCaseFieldKey(key: string): string {
  return key.trim().toLowerCase().replace(/\s+/g, "_")
}

function buildCompanyNameById(
  rows: { id: unknown; name: unknown; status?: unknown }[] | null,
  { includeArchived }: { includeArchived: boolean } = { includeArchived: false }
): Map<string, string> {
  const map = new Map<string, string>()
  for (const r of rows ?? []) {
    if (r.id === null || r.id === undefined) continue
    if (!includeArchived && isArchivedStatus(r.status)) continue
    const id = String(r.id)
    const name =
      r.name === null || r.name === undefined ? "" : String(r.name).trim()
    map.set(id, name)
  }
  return map
}

function buildUseCaseFieldEntries(
  row: Record<string, unknown>,
  companyNameById: Map<string, string>
): UseCaseFieldEntry[] {
  const preferredOrder = new Map<string, number>([
    ["title", 10],
    ["content", 20],
    ["url", 30],
    ["id", 990],
    ["created_at", 995],
  ])

  return Object.keys(row)
    .filter((key) => !HIDDEN_USE_CASE_DETAIL_KEYS.has(normalizeUseCaseFieldKey(key)))
    .sort((a, b) => {
      const na = normalizeUseCaseFieldKey(a)
      const nb = normalizeUseCaseFieldKey(b)
      const ra = preferredOrder.get(na) ?? 100
      const rb = preferredOrder.get(nb) ?? 100
      if (ra !== rb) return ra - rb
      return a.localeCompare(b)
    })
    .map((key) => {
      if (normalizeUseCaseFieldKey(key) === "company_id") {
        const rawId = formatUseCaseCell(row[key])
        const resolved =
          rawId && companyNameById.has(rawId)
            ? companyNameById.get(rawId)!
            : ""
        return {
          key,
          label: "Organization",
          value: resolved,
        }
      }
      if (normalizeUseCaseFieldKey(key) === "industry") {
        return {
          key,
          label: "Category",
          value: formatUseCaseCell(row[key]),
        }
      }
      if (normalizeUseCaseFieldKey(key) === "url") {
        return {
          key,
          label: "Source",
          value: formatUseCaseCell(row[key]),
        }
      }
      if (normalizeUseCaseFieldKey(key) === "created_at") {
        return {
          key,
          label: snakeCaseToFieldLabel(key),
          value: formatUseCaseDate(row[key]),
        }
      }
      return {
        key,
        label: snakeCaseToFieldLabel(key),
        value: formatUseCaseCell(row[key]),
      }
    })
}

function pickCoord(
  row: Record<string, unknown>,
  keys: string[]
): number | null {
  for (const k of keys) {
    const v = row[k]
    if (v === null || v === undefined || v === "") continue
    const n = typeof v === "number" ? v : Number(v)
    if (Number.isFinite(n)) return n
  }
  return null
}

/**
 * Every column AI_Atlas_Use_Cases actually has:
 *
 *   id, company_id, type, title, summary, content, industry, continent,
 *   country, city, latitude, longitude, published_at, status, is_trending,
 *   source_name, confidence_score, created_at, URL
 *
 * Note `URL` is uppercase, and that there is no image_url, updated_at, sector,
 * location, name, description, website_url or reference_url. The mappers below
 * used to read those names and silently produce null for all of them — which
 * is why "View source" never rendered on any detail page (it looked for
 * reference_url/url/website_url and never found the real `URL`). Fields the
 * table doesn't have are now written as an explicit null so the gap is visible
 * rather than looking like a working lookup.
 */

/** Normalize a Supabase row from AI_Atlas_Use_Cases into a typed point for the globe. */
function rowToUseCaseWithCoords(
  row: Record<string, unknown>,
  companyNameById: Map<string, string>
): UseCaseWithCoords | null {
  const id = row.id
  if (id === null || id === undefined || id === "") return null
  if (isArchivedStatus(row.status)) return null

  const lat = pickCoord(row, ["lat", "latitude", "Lat", "Latitude"])
  const lng = pickCoord(row, ["lng", "longitude", "lon", "Lng", "Longitude"])
  if (lat === null || lng === null) return null

  const str = (v: unknown) =>
    v === null || v === undefined ? null : String(v)

  return {
    id: String(id),
    company_id: str(row.company_id),
    status: str(row.status),
    title: str(row.title),
    name: null,
    description: str(row.summary),
    sector: null,
    industry: str(row.industry),
    city: str(row.city),
    country: str(row.country),
    location: null,
    // USE_CASES_ROW_SELECT has no company_name column, so this was always null
    // and the company name reached the globe only as a fieldEntries value,
    // resolved from company_id. fieldEntries is no longer shipped here, so the
    // resolution moves onto the field itself - otherwise searching the globe by
    // company would quietly stop matching.
    company_name: companyNameById.get(String(row.company_id ?? "")) ?? null,
    website_url: null,
    reference_url: null,
    url: str(row.URL),
    image_url: null,
    created_at: str(row.created_at),
    updated_at: null,
    lat,
    lng,
    type: str(row.type),
    continent: str(row.continent),
  }
}

function rowToUseCaseCatalogRow(
  row: Record<string, unknown>,
  companyNameById: Map<string, string>,
  {
    includeArchived,
    publishedOnly,
    includeFieldEntries,
  }: { includeArchived: boolean; publishedOnly: boolean; includeFieldEntries: boolean } = {
    includeArchived: false,
    publishedOnly: false,
    // Defaults to true so getUseCaseCatalogRowById (single-row detail,
    // called with no third argument) is unaffected. getUseCasesCatalogRows
    // (the bulk list) passes includeFieldEntries: false explicitly.
    includeFieldEntries: true,
  }
): UseCaseCatalogRow | null {
  const id = row.id
  if (id === null || id === undefined || id === "") return null
  if (!includeArchived && isArchivedStatus(row.status)) return null
  if (publishedOnly && !isPublishedStatus(row.status)) return null

  const str = (v: unknown) =>
    v === null || v === undefined ? null : String(v)
  const companyId = str(row.company_id)
  const normalizedCompanyName =
    str(row.company_name)?.trim() ||
    (companyId ? companyNameById.get(companyId)?.trim() : "") ||
    null
  const lat = pickCoord(row, ["lat", "latitude", "Lat", "Latitude"])
  const lng = pickCoord(row, ["lng", "longitude", "lon", "Lng", "Longitude"])

  return {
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
    company_name: normalizedCompanyName,
    website_url: null,
    reference_url: null,
    url: str(row.URL),
    image_url: null,
    created_at: str(row.created_at),
    updated_at: null,
    lat,
    lng,
    fieldEntries: includeFieldEntries ? buildUseCaseFieldEntries(row, companyNameById) : undefined,
  }
}

const SUPABASE_PAGE_SIZE = 1000

/** Fetch every row of `table`, paging past Supabase's 1000-row REST limit
  * with `.range()`. `orderBy` columns must produce a deterministic row order
  * (add a tie-breaker like `id`) so no row is skipped or duplicated across
  * pages. */
async function fetchAllRows<T>(
  supabase: SupabaseClient,
  table: string,
  opts: { select: string; orderBy: string[]; eq?: [string, string] }
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; from < 100000; from += SUPABASE_PAGE_SIZE) {
    let query = supabase.from(table).select(opts.select)
    for (const column of opts.orderBy) query = query.order(column)
    if (opts.eq) query = query.eq(opts.eq[0], opts.eq[1])
    const { data, error } = await query.range(from, from + SUPABASE_PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...((data ?? []) as T[]))
    if ((data?.length ?? 0) < SUPABASE_PAGE_SIZE) break
  }
  return rows
}

/** Fetch every row of AI_Atlas_Companies, paging past Supabase's 1000-row REST
  * limit. Ordering by name then id keeps pages deterministic (id breaks ties on
  * duplicate names), so no row is skipped or duplicated across pages. */
async function fetchAllCompanies<T = { id: unknown; name: unknown; status?: unknown }>(
  supabase: SupabaseClient,
  opts: { select: string; publishedOnly?: boolean } = { select: "id, name, status" }
): Promise<T[]> {
  return fetchAllRows<T>(supabase, "AI_Atlas_Companies", {
    select: opts.select,
    orderBy: ["name", "id"],
    eq: opts.publishedOnly ? ["status", "published"] : undefined,
  })
}

/**
 * The id -> name lookup every case page needs, cached.
 *
 * getUseCaseCatalogRowById paged the whole companies table on every call just
 * to translate one company_id, and it is called twice per case page view
 * (generateMetadata and the page body) plus once per GET /api/use-cases/[id].
 * At 1302 rows that is ~124 KB a call, ~255 KB a page view, and roughly 175 MB
 * for a full crawl of the case pages - most of the remaining Supabase egress.
 *
 * This caches the rows, not the Map. unstable_cache round-trips through JSON,
 * and JSON.stringify(new Map(...)) is "{}", so caching buildCompanyNameById's
 * return value would hand back an empty map on every hit and blank every
 * company name on the site without raising anything.
 *
 * Note the default select and the absence of publishedOnly: that matches what
 * this path fetched before. getCachedCompaniesWithCoords is not a substitute -
 * it filters to published, and buildCompanyNameById excludes only archived, so
 * reusing it would silently drop pending companies' names.
 */
const getCachedCompanyNameRows = unstable_cache(
  async () => {
    const supabase = createServiceRoleClient() ?? (await createClient())
    return fetchAllCompanies(supabase)
  },
  ["company-name-rows-v1"],
  { revalidate: 86400, tags: [CACHE_TAGS.companies, CACHE_TAGS.catalog] },
)

// is_trending, source_name, confidence_score and published_at are deliberately
// not fetched here: they are in HIDDEN_USE_CASE_DETAIL_KEYS, so the row
// mappers below never map them onto UseCaseCatalogRow/UseCaseWithCoords and
// buildUseCaseFieldEntries filters them out of fieldEntries too — fetched
// weight that reached no output. getUseCaseCatalogRowById fetches "*"
// directly and is unaffected. app/api/quality/route.ts also reads
// source_name/confidence_score, but via its own independent select("*")
// against the table, not through this constant.
const USE_CASES_ROW_SELECT =
  "id,company_id,type,title,summary,industry,continent,country,city,latitude,longitude,status,created_at,\"URL\""

/** Fetch every row of AI_Atlas_Use_Cases, paging past Supabase's 1000-row
  * REST limit (the table currently has 1500+ rows). */
async function fetchAllUseCases(
  supabase: SupabaseClient,
  opts: { select?: string; publishedOnly?: boolean } = {}
): Promise<Record<string, unknown>[]> {
  return fetchAllRows<Record<string, unknown>>(supabase, "AI_Atlas_Use_Cases", {
    select: opts.select ?? USE_CASES_ROW_SELECT,
    orderBy: ["id"],
    eq: opts.publishedOnly ? ["status", "published"] : undefined,
  })
}

export async function getUseCasesWithCoords(
  opts: { publishedOnly?: boolean } = {}
): Promise<UseCaseWithCoords[]> {
  const { publishedOnly = false } = opts
  // Prefer service role on the server so reads work even when RLS has no policy yet.
  // For production, prefer fixing RLS (see supabase/migrations) and you may omit the service key.
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const [companiesData, rows] = await Promise.all([
    fetchAllCompanies(supabase),
    fetchAllUseCases(supabase, { publishedOnly }),
  ])

  const companyNameById = buildCompanyNameById(companiesData)

  return rows
    .map((row) => rowToUseCaseWithCoords(row, companyNameById))
    .filter(Boolean) as UseCaseWithCoords[]
}

export const getCachedUseCasesWithCoords = unstable_cache(
  // v3 drops fieldEntries from the row shape. The key has to move with the
  // shape: entries written under v2 are still valid for their full 24h and
  // would keep serving the old, larger payload after the deploy.
  async () => getUseCasesWithCoords({ publishedOnly: true }),
  ["use-cases-with-coords-v3"],
  { revalidate: 86400, tags: [CACHE_TAGS.useCases, CACHE_TAGS.catalog] },
)

export const getCachedUseCasesCatalogRows = unstable_cache(
  async () => getUseCasesCatalogRows({ publishedOnly: true }),
  ["use-cases-catalog-rows-v1"],
  { revalidate: 86400, tags: [CACHE_TAGS.useCases, CACHE_TAGS.catalog] },
)

export type GetUseCasesCatalogRowsOptions = {
  includeArchived?: boolean
  publishedOnly?: boolean
}

export async function updateUseCaseStatus(
  id: string,
  status: string,
): Promise<{ ok: boolean; status?: UseCaseStatus; error?: string }> {
  if (!(USE_CASE_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: `Invalid status: ${status}` }
  }
  const supabase = createServiceRoleClient() ?? (await createClient())
  const { error } = await supabase
    .from("AI_Atlas_Use_Cases")
    .update({ status })
    .eq("id", id)
  if (error) {
    console.error("Error updating use case status:", error)
    return { ok: false, error: error.message }
  }
  return { ok: true, status: status as UseCaseStatus }
}

export async function getUseCasesCatalogRows(
  opts: GetUseCasesCatalogRowsOptions = {}
): Promise<UseCaseCatalogRow[]> {
  const { includeArchived = false, publishedOnly = false } = opts
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  // Exclude content — the heaviest column (~1MB for 639 rows). The detail
  // modal lazy-loads it per-row via getUseCaseContent(id).
  const [companiesData, rows] = await Promise.all([
    fetchAllCompanies(supabase),
    fetchAllUseCases(supabase, { publishedOnly }),
  ])

  const companyNameById = buildCompanyNameById(companiesData, { includeArchived })

  // Bulk list: also exclude fieldEntries, the heaviest remaining piece
  // (~0.98 MB of redundant {key,label,value} triples). Detail views fetch
  // the full row, fieldEntries included, from GET /api/use-cases/[id] when
  // they open — see getUseCaseCatalogRowById below.
  return rows
    .map((row) =>
      rowToUseCaseCatalogRow(row, companyNameById, {
        includeArchived,
        publishedOnly,
        includeFieldEntries: false,
      })
    )
    .filter(Boolean) as UseCaseCatalogRow[]
}

// Wrapped in React's cache(): generateMetadata and the page component both
// need this row, and without memoisation each view issued the single-row select
// twice - verified with a probe, two round trips 10ms apart.
export const getUseCaseCatalogRowById = cache(async (
  id: string,
  { includeArchived = false }: { includeArchived?: boolean } = {}
): Promise<UseCaseCatalogRow | null> => {
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const [companiesData, useCaseResult] = await Promise.all([
    getCachedCompanyNameRows(),
    supabase
      .from("AI_Atlas_Use_Cases")
      .select("*")
      .eq("id", id)
      .maybeSingle(),
  ])

  if (useCaseResult.error) {
    console.error("Error fetching use case by id for catalog detail:", useCaseResult.error)
    return null
  }

  if (!useCaseResult.data) return null

  const companyNameById = buildCompanyNameById(companiesData)

  return rowToUseCaseCatalogRow(
    useCaseResult.data as Record<string, unknown>,
    companyNameById,
    { includeArchived, publishedOnly: false, includeFieldEntries: true }
  )
})

/** Lazy-load only the content column for a single use case — used by the
  * detail modal to avoid shipping ~1MB of content in the list query. */
export async function getUseCaseContent(
  id: string,
): Promise<string | null> {
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const { data, error } = await supabase
    .from("AI_Atlas_Use_Cases")
    .select("content")
    .eq("id", id)
    .maybeSingle()

  if (error || !data) return null
  const row = data as Record<string, unknown>
  return typeof row.content === "string" ? row.content : null
}

/** Exactly what a related-case card renders. */
export type RelatedCard = Pick<
  UseCaseCatalogRow,
  "id" | "title" | "name" | "status" | "company_name" | "industry" | "country" | "created_at" | "updated_at"
>

export function toRelatedCard(row: UseCaseCatalogRow): RelatedCard {
  return {
    id: row.id,
    title: row.title,
    name: row.name,
    status: row.status,
    company_name: row.company_name,
    industry: row.industry,
    country: row.country,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type EmbeddedCompany = { name?: unknown; status?: unknown } | null

/** The embedded company's trimmed name, or null when it is missing or archived. */
function embeddedCompanyName(company: unknown): string | null {
  const c = (Array.isArray(company) ? company[0] : company) as EmbeddedCompany | undefined
  if (!c || isArchivedStatus(c.status)) return null
  const name = c.name == null ? "" : String(c.name).trim()
  return name || null
}

export type UseCaseView = { row: UseCaseCatalogRow; related: RelatedCard[] }

/** The uncached body of getCachedUseCaseView, also read by scripts/check-page-fingerprints.mjs. */
export async function buildUseCaseView(id: string): Promise<UseCaseView | null> {
  if (!UUID_RE.test(id)) return null
  const supabase = createServiceRoleClient() ?? (await createClient())

  const { data, error } = await supabase
    .from("AI_Atlas_Use_Cases")
    .select("*, company:AI_Atlas_Companies(name,status)")
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle()
  if (error) {
    // Thrown, not returned as null: a cached null would be a 15-day 404.
    console.error("Error fetching use case view:", error)
    throw new Error(`Use case view query failed: ${error.message}`)
  }
  if (!data) return null

  const { company, ...rawRow } = data as Record<string, unknown>
  const companyId = rawRow.company_id
  const embedded = (Array.isArray(company) ? company[0] : company) as
    | { name?: unknown; status?: unknown }
    | null
    | undefined
  const companyNameById = buildCompanyNameById(
    companyId != null && embedded ? [{ id: companyId, name: embedded.name, status: embedded.status }] : [],
  )
  const row = rowToUseCaseCatalogRow(rawRow, companyNameById, {
    includeArchived: false,
    publishedOnly: true,
    includeFieldEntries: true,
  })
  if (!row) return null

  const { data: indexRow, error: indexError } = await supabase
    .from("AI_Atlas_Related_Index")
    .select("related_ids")
    .eq("use_case_id", id)
    .maybeSingle()

  if (indexError) {
    console.warn("Related index read failed, scoring against the catalogue:", indexError.message)
  }

  let related: RelatedCard[]
  if (indexRow && !indexError) {
    const ids = ((indexRow as { related_ids?: unknown }).related_ids ?? []) as string[]
    const { data: relatedRows, error: relatedError } = ids.length
      ? await supabase
          .from("AI_Atlas_Use_Cases")
          .select("id,title,status,industry,country,created_at,company_id,company:AI_Atlas_Companies(name,status)")
          .in("id", ids)
          .eq("status", "published")
      : { data: [], error: null }
    if (relatedError) {
      throw new Error(`Related cards query failed: ${relatedError.message}`)
    }
    const byId = new Map<string, RelatedCard>()
    for (const r of (relatedRows ?? []) as Record<string, unknown>[]) {
      const str = (v: unknown) => (v == null ? null : String(v))
      byId.set(String(r.id), {
        id: String(r.id),
        title: str(r.title),
        name: null,
        status: str(r.status),
        company_name: embeddedCompanyName(r.company),
        industry: str(r.industry),
        country: str(r.country),
        created_at: str(r.created_at),
        updated_at: null,
      })
    }
    related = ids.flatMap((rid) => {
      const card = byId.get(rid)
      return card ? [card] : []
    })
  } else {
    // The index is filled after a case is published, so a brand-new case
    // has no row yet; score it against the live catalogue (uncached, as
    // this runs inside a cache callback) until the index catches up.
    const rows = await getUseCasesCatalogRows({ publishedOnly: true })
    related = relatedUseCasesFor(row, rows).map((item) => toRelatedCard(item.row))
  }

  return { row, related }
}

/**
 * Everything a case page reads, in one entry keyed by the case id and tagged
 * `uc:<id>`, so purging that tag refreshes this page and nothing else. It
 * reads Supabase directly: unstable_cache inside another unstable_cache's
 * callback bypasses the cache, so no cached getter may be called in here. The
 * coarse tags are kept for the transition, while existing purge paths still
 * use them.
 */
export const getCachedUseCaseView = (id: string) =>
  unstable_cache(
    () => buildUseCaseView(id),
    ["use-case-view-v1", id],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [useCaseTag(id), CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()

/** Minimal fields for the per-use-case OG image, from one query with the
  * company embedded. Not getUseCaseCatalogRowById: that reads the whole
  * companies table, far too much for a route crawlers hit once per shared URL.
  * Keyed and tagged like the case view so the image refreshes with its page. */
export const getUseCaseOgSummary = (id: string) =>
  unstable_cache(
    async (): Promise<{
      title: string
      companyName: string | null
      industry: string | null
      location: string | null
    } | null> => {
      if (!UUID_RE.test(id)) return null
      const supabase = createServiceRoleClient() ?? (await createClient())

      const { data, error } = await supabase
        .from("AI_Atlas_Use_Cases")
        .select("title,industry,city,country,company:AI_Atlas_Companies(name,status)")
        .eq("id", id)
        // Published only: this image is public and cached, and an
        // unpublished case's title should not reach a share card or a crawler.
        // An unpublished id gets the generic card, as a missing one does.
        .eq("status", "published")
        .maybeSingle()

      // Thrown, not returned as null: a cached null would be a 15-day generic card.
      if (error) throw new Error(`Use case OG query failed: ${error.message}`)
      if (!data) return null
      const row = data as Record<string, unknown>

      const str = (v: unknown) => (v == null ? "" : String(v).trim())
      const location = [str(row.city), str(row.country)].filter(Boolean).join(", ")
      return {
        title: str(row.title),
        companyName: embeddedCompanyName(row.company),
        industry: str(row.industry) || null,
        location: location || null,
      }
    },
    ["use-case-og-v1", id],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [useCaseTag(id), CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()

export interface RelatedUseCaseCard {
  id: string
  title: string
  companyName: string | null
  industry: string | null
  country: string | null
}

/** Lightweight published-only lookup for blog article related_case_ids. */
export async function getPublishedUseCaseCardsByIds(
  ids: string[]
): Promise<RelatedUseCaseCard[]> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)))
  if (uniqueIds.length === 0) return []

  const supabase = createServiceRoleClient() ?? (await createClient())
  const { data, error } = await supabase
    .from("AI_Atlas_Use_Cases")
    .select("id,title,company_id,industry,country")
    .in("id", uniqueIds)
    .eq("status", "published")

  if (error) throw new Error(`Related use cases query failed: ${error.message}`)
  if (!data || data.length === 0) return []

  const str = (v: unknown) => (v == null ? "" : String(v).trim())
  const rows = data as Array<Record<string, unknown>>
  const companyIds = Array.from(
    new Set(rows.map((r) => str(r.company_id)).filter(Boolean))
  )

  const companyNameById = new Map<string, string>()
  if (companyIds.length > 0) {
    const { data: companies, error: companiesError } = await supabase
      .from("AI_Atlas_Companies")
      .select("id,name")
      .in("id", companyIds)
      .eq("status", "published")
    if (companiesError) {
      throw new Error(`Related companies query failed: ${companiesError.message}`)
    }
    for (const c of (companies ?? []) as Array<Record<string, unknown>>) {
      const cid = str(c.id)
      const cname = str(c.name)
      if (cid && cname) companyNameById.set(cid, cname)
    }
  }

  const cardById = new Map<string, RelatedUseCaseCard>()
  for (const r of rows) {
    const id = str(r.id)
    const title = str(r.title)
    if (!id || !title) continue
    const cid = str(r.company_id)
    cardById.set(id, {
      id,
      title,
      companyName: cid ? (companyNameById.get(cid) ?? null) : null,
      industry: str(r.industry) || null,
      country: str(r.country) || null,
    })
  }

  return uniqueIds
    .map((id) => cardById.get(id))
    .filter((card): card is RelatedUseCaseCard => Boolean(card))
}

/** The uncached body of getCachedBlogPostCards, also read by scripts/check-page-fingerprints.mjs. */
export const buildBlogPostCards = getPublishedUseCaseCardsByIds

// 15 days like the blog caches the page already reads; the row-event flush purges blogPostTag when a listed case changes.
export async function getCachedBlogPostCards(
  slug: string,
  ids: string[]
): Promise<RelatedUseCaseCard[]> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)))
  const sortedIds = [...uniqueIds].sort()
  const cards = await unstable_cache(
    () => buildBlogPostCards(sortedIds),
    ["blog-post-cards-v1", slug, ...sortedIds],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [blogPostTag(slug), CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()
  const cardById = new Map(cards.map((card) => [card.id, card]))
  return uniqueIds
    .map((id) => cardById.get(id))
    .filter((card): card is RelatedUseCaseCard => Boolean(card))
}

function formatUtcMsAsCentralEurope(ms: number): string {
  return formatAtlasDateTime(ms)
}

async function fetchLatestCreatedAtMs(
  supabase: SupabaseClient,
  table: string
): Promise<number | null> {
  // Ask the DB for just the single newest row (it does the sorting), instead
  // of fetching all rows and computing max in JS — that previously hit
  // Supabase's 1000-row REST cap and silently ignored the rest.
  const { data, error } = await supabase
    .from(table)
    .select("created_at")
    .order("created_at", { ascending: false })
    .limit(1)

  if (error) {
    console.error(`[getLatestAtlasDataUpdateCetDisplay] ${table}:`, error.message)
    return null
  }

  const raw = (data as { created_at: string | null }[] | null)?.[0]?.created_at
  if (raw == null) return null
  const t = Date.parse(raw)
  return Number.isFinite(t) ? t : null
}

/**
 * Latest `created_at` value across `AI_Atlas_Companies` and
 * `AI_Atlas_Use_Cases`, shown in Central European local time (Europe/Berlin).
 */
export async function getLatestAtlasDataUpdateCetDisplay(): Promise<string> {
  const supabase =
    createServiceRoleClient() ?? (await createClient())

  const [mCompanies, mUseCases] = await Promise.all([
    fetchLatestCreatedAtMs(supabase, "AI_Atlas_Companies"),
    fetchLatestCreatedAtMs(supabase, "AI_Atlas_Use_Cases"),
  ])

  const candidates = [mCompanies, mUseCases].filter(
    (n): n is number => n != null
  )
  if (candidates.length === 0) return "—"
  const ms = Math.max(...candidates)
  return formatUtcMsAsCentralEurope(ms)
}

export const getCachedLatestAtlasDataUpdateCetDisplay = unstable_cache(
  async () => getLatestAtlasDataUpdateCetDisplay(),
  ["latest-data-update-cet-v1"],
  { revalidate: 86400, tags: [CACHE_TAGS.useCases, CACHE_TAGS.catalog] },
)

export type TaxonomyCount = { industry: string | null; country: string | null; n: number }

let taxonomyRpcWarned = false

/**
 * Published use case counts per (industry, country), from the
 * atlas_published_taxonomy_counts RPC. The RPC is not in every database yet, so
 * on any RPC error this selects just the two columns and aggregates in JS; both
 * paths count status = 'published' rows exactly as the catalogue lists them.
 * Uncached and throwing: it only runs inside a keyed view cache.
 */
export async function fetchPublishedTaxonomyCounts(): Promise<TaxonomyCount[]> {
  const supabase = createServiceRoleClient() ?? (await createClient())
  const { data, error } = await supabase.rpc("atlas_published_taxonomy_counts")
  if (!error) {
    return ((data ?? []) as { industry: string | null; country: string | null; n: number | string }[]).map((r) => ({
      industry: r.industry ?? null,
      country: r.country ?? null,
      n: Number(r.n),
    }))
  }

  if (!taxonomyRpcWarned) {
    taxonomyRpcWarned = true
    console.warn("atlas_published_taxonomy_counts failed, aggregating in JS:", error.message)
  }
  const rows = await fetchAllRows<{ industry: string | null; country: string | null }>(
    supabase,
    "AI_Atlas_Use_Cases",
    { select: "industry,country", orderBy: ["id"], eq: ["status", "published"] },
  )
  const counts = new Map<string, TaxonomyCount>()
  for (const r of rows) {
    const industry = r.industry ?? null
    const country = r.country ?? null
    const key = JSON.stringify([industry, country])
    const existing = counts.get(key)
    if (existing) existing.n += 1
    else counts.set(key, { industry, country, n: 1 })
  }
  return Array.from(counts.values())
}

function postgrestQuote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

/**
 * The published rows of one taxonomy bucket, as getUseCasesCatalogRows would
 * list them (same columns, same id order, company name from an embedded
 * company that is dropped when archived), without reading the rest of the
 * catalogue. `values` are the raw column values of the bucket; `includeNull`
 * adds rows where the column is null. Throws on any query error.
 */
export async function fetchPublishedRowsByTaxonomy(
  column: "industry" | "country",
  values: string[],
  includeNull: boolean,
): Promise<UseCaseCatalogRow[]> {
  const supabase = createServiceRoleClient() ?? (await createClient())
  const raw: Record<string, unknown>[] = []
  for (let from = 0; from < 100000; from += SUPABASE_PAGE_SIZE) {
    let query = supabase
      .from("AI_Atlas_Use_Cases")
      .select(`${USE_CASES_ROW_SELECT},company:AI_Atlas_Companies(name,status)`)
      .eq("status", "published")
    if (values.length === 0) {
      query = query.is(column, null)
    } else if (includeNull) {
      query = query.or(`${column}.is.null,${column}.in.(${values.map(postgrestQuote).join(",")})`)
    } else {
      query = query.in(column, values)
    }
    const { data, error } = await query.order("id").range(from, from + SUPABASE_PAGE_SIZE - 1)
    if (error) throw new Error(`Hub rows query failed: ${error.message}`)
    raw.push(...((data ?? []) as unknown as Record<string, unknown>[]))
    if ((data?.length ?? 0) < SUPABASE_PAGE_SIZE) break
  }

  const embeddedCompanies: { id: unknown; name: unknown; status?: unknown }[] = []
  const plain = raw.map((r) => {
    const { company, ...rest } = r
    const embedded = (Array.isArray(company) ? company[0] : company) as
      | { name?: unknown; status?: unknown }
      | null
      | undefined
    if (rest.company_id != null && embedded) {
      embeddedCompanies.push({ id: rest.company_id, name: embedded.name, status: embedded.status })
    }
    return rest
  })
  const companyNameById = buildCompanyNameById(embeddedCompanies)
  return plain
    .map((row) =>
      rowToUseCaseCatalogRow(row, companyNameById, {
        includeArchived: false,
        publishedOnly: true,
        includeFieldEntries: false,
      }),
    )
    .filter(Boolean) as UseCaseCatalogRow[]
}
