import { unstable_cache } from "next/cache"
import {
  CACHE_TAGS,
  DETAIL_REVALIDATE_SECONDS,
  countryTag,
  industryTag,
  sectorTag,
} from "@/lib/cache-tags"
import {
  fetchPublishedRowsByTaxonomy,
  fetchPublishedTaxonomyCounts,
  type TaxonomyCount,
} from "@/lib/data"
import { buildCountryDetail, type CountryDetail } from "@/lib/data-countries"
import {
  SECTORS,
  buildIndustryDetail,
  buildSectorDetail,
  slugifyTaxonomyValue,
  type IndustryDetail,
  type IndustryNavItem,
  type SectorDetail,
} from "@/lib/data-industries"

/**
 * Keyed views for the three hub pages. Each is one cache entry per slug with
 * its own tag, so the page carries that tag and none of the catalogue's. They
 * read Supabase directly: a cached getter called inside another unstable_cache
 * bypasses the cache. A genuine miss returns null; any query error throws, so
 * an error is never cached as a 15-day 404.
 */

const SLUG_RE = /^[a-z0-9-]{1,120}$/

type Taxon = {
  name: string
  slug: string
  n: number
  values: string[]
  includeNull: boolean
}

/** Groups the counts by slug the way the catalogue's bucket builders do. */
function taxaOf(counts: TaxonomyCount[], field: "industry" | "country", emptyLabel: string | null): Taxon[] {
  const bySlug = new Map<string, { names: Map<string, number>; values: Set<string>; includeNull: boolean; n: number }>()
  for (const c of counts) {
    const raw = c[field]
    const name = raw?.trim() || emptyLabel
    if (!name) continue
    const slug = slugifyTaxonomyValue(name)
    if (!slug) continue
    let entry = bySlug.get(slug)
    if (!entry) {
      entry = { names: new Map(), values: new Set(), includeNull: false, n: 0 }
      bySlug.set(slug, entry)
    }
    entry.names.set(name, (entry.names.get(name) ?? 0) + c.n)
    if (raw === null) entry.includeNull = true
    else entry.values.add(raw)
    entry.n += c.n
  }
  return Array.from(bySlug.entries()).map(([slug, entry]) => ({
    slug,
    name: Array.from(entry.names.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    n: entry.n,
    values: Array.from(entry.values),
    includeNull: entry.includeNull,
  }))
}

function industryNav(counts: TaxonomyCount[]): IndustryNavItem[] {
  return taxaOf(counts, "industry", "Uncategorized")
    .map((t) => ({ name: t.name, slug: t.slug, useCaseCount: t.n }))
    .sort((a, b) => b.useCaseCount - a.useCaseCount || a.name.localeCompare(b.name))
}

export type IndustryView = {
  detail: Omit<IndustryDetail, "relatedReports">
  industries: IndustryNavItem[]
}

/** The uncached body of getCachedIndustryView, also read by scripts/check-page-fingerprints.mjs. */
export async function buildIndustryView(slug: string): Promise<IndustryView | null> {
  if (!SLUG_RE.test(slug)) return null
  const counts = await fetchPublishedTaxonomyCounts()
  const taxon = taxaOf(counts, "industry", "Uncategorized").find((t) => t.slug === slug)
  if (!taxon) return null
  const rows = await fetchPublishedRowsByTaxonomy("industry", taxon.values, taxon.includeNull)
  const detail = buildIndustryDetail(rows, slug)
  if (!detail) throw new Error(`Industry view for ${slug} found no rows for a counted industry`)
  return { detail, industries: industryNav(counts) }
}

export const getCachedIndustryView = async (slug: string): Promise<IndustryView | null> => {
  if (!SLUG_RE.test(slug)) return null
  return unstable_cache(
    () => buildIndustryView(slug),
    ["industry-view-v2", slug],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [industryTag(slug), CACHE_TAGS.hubCounts, CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()
}

export type CountryView = { detail: CountryDetail }

/** The uncached body of getCachedCountryView, also read by scripts/check-page-fingerprints.mjs. */
export async function buildCountryView(slug: string): Promise<CountryView | null> {
  if (!SLUG_RE.test(slug)) return null
  const counts = await fetchPublishedTaxonomyCounts()
  const taxon = taxaOf(counts, "country", null).find((t) => t.slug === slug)
  if (!taxon) return null
  const rows = await fetchPublishedRowsByTaxonomy("country", taxon.values, false)
  const detail = buildCountryDetail(rows, slug)
  if (!detail) throw new Error(`Country view for ${slug} found no rows for a counted country`)
  return { detail }
}

export const getCachedCountryView = async (slug: string): Promise<CountryView | null> => {
  if (!SLUG_RE.test(slug)) return null
  return unstable_cache(
    () => buildCountryView(slug),
    ["country-view-v1", slug],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [countryTag(slug), CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()
}

export type SectorView = {
  detail: SectorDetail
  industries: IndustryNavItem[]
}

/** The uncached body of getCachedSectorView, also read by scripts/check-page-fingerprints.mjs. */
export async function buildSectorView(slug: string): Promise<SectorView | null> {
  const sector = SECTORS.find((item) => item.slug === slug)
  if (!sector) return null
  const counts = await fetchPublishedTaxonomyCounts()
  const members = new Set(sector.industries)
  const memberCounts = counts.filter((c) => members.has(c.industry?.trim() ?? ""))
  if (memberCounts.length === 0) return null
  const values = Array.from(new Set(memberCounts.map((c) => c.industry as string)))
  const rows = await fetchPublishedRowsByTaxonomy("industry", values, false)
  const detail = buildSectorDetail(sector, rows)
  if (!detail) throw new Error(`Sector view for ${slug} found no rows for counted industries`)
  return { detail, industries: industryNav(counts) }
}

export const getCachedSectorView = async (slug: string): Promise<SectorView | null> => {
  const sector = SECTORS.find((item) => item.slug === slug)
  if (!sector) return null
  return unstable_cache(
    () => buildSectorView(slug),
    ["sector-view-v2", slug],
    {
      revalidate: DETAIL_REVALIDATE_SECONDS,
      tags: [sectorTag(slug), CACHE_TAGS.hubCounts, CACHE_TAGS.useCases, CACHE_TAGS.companies],
    },
  )()
}
