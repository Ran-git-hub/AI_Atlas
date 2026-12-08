import gicsWhitelist from "@/data/gics-industries.json"
import { getSectorSearchName } from "@/lib/industry-metadata"
import {
  computeRelatedIndexRows,
  relatedIndexChanges,
  type RelatedIndexRow,
} from "@/lib/related-index"
import type { UseCaseCatalogRow } from "@/lib/types"

export type UseCaseEventRow = {
  status: string | null
  title: string | null
  summary: string | null
  industry: string | null
  country: string | null
  city: string | null
  company_id: string | null
  created_at: string | null
  updated_at: string | null
}

export type CompanyEventRow = {
  status: string | null
  name: string | null
  logo_url: string | null
  latitude: number | null
  longitude: number | null
}

export type CacheEvent =
  | { id: number; tbl: "use_cases"; row_id: string; old: UseCaseEventRow | null; new: UseCaseEventRow | null; tags: string[] }
  | { id: number; tbl: "companies"; row_id: string; old: CompanyEventRow | null; new: CompanyEventRow | null; tags: string[] }

export type ExpansionInput = {
  events: CacheEvent[]
  catalogRows: UseCaseCatalogRow[]
  previousIndex: RelatedIndexRow[]
  blogPosts: { slug: string; relatedCaseIds: string[] }[]
}

export type ExpansionResult = {
  tags: string[]
  indexUpserts: RelatedIndexRow[]
  indexDeletes: string[]
}

// Same conversion as slugifyTaxonomyValue in lib/data-industries.ts, which cannot be imported here without pulling in Next.
function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

const SECTOR_SLUG_BY_INDUSTRY = new Map<string, string>()
for (const sector of gicsWhitelist.sectors) {
  const sectorSlug = slug(getSectorSearchName(sector.name))
  for (const industry of sector.industries) SECTOR_SLUG_BY_INDUSTRY.set(industry, sectorSlug)
}

function isPublished(status: string | null | undefined): boolean {
  return status?.trim().toLowerCase() === "published"
}

function industrySlug(industry: string | null | undefined): string {
  return slug(industry?.trim() || "Uncategorized")
}

function addTaxonomyTags(
  tags: Set<string>,
  industry: string | null | undefined,
  country: string | null | undefined,
): void {
  tags.add(`industry:${industrySlug(industry)}`)
  const sector = SECTOR_SLUG_BY_INDUSTRY.get(industry?.trim() ?? "")
  if (sector) tags.add(`sector:${sector}`)
  const countrySlug = country?.trim() ? slug(country) : ""
  if (countrySlug) tags.add(`country:${countrySlug}`)
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

export function mergeEventTags(expanded: string[], events: { tags?: string[] }[]): string[] {
  const all = new Set(expanded)
  for (const event of events) for (const tag of event.tags ?? []) all.add(tag)
  return [...all].sort()
}

export function expandEvents(input: ExpansionInput): ExpansionResult {
  const { events, catalogRows, previousIndex, blogPosts } = input
  if (events.length === 0) return { tags: [], indexUpserts: [], indexDeletes: [] }

  const tags = new Set<string>(["catalog"])
  const postsByCase = new Map<string, string[]>()
  for (const post of blogPosts) {
    for (const id of post.relatedCaseIds) {
      const list = postsByCase.get(id)
      if (list) list.push(post.slug)
      else postsByCase.set(id, [post.slug])
    }
  }

  const nextIndex = computeRelatedIndexRows(catalogRows)
  for (const id of relatedIndexChanges(previousIndex, nextIndex)) tags.add(`uc:${id}`)

  const previousById = new Map(previousIndex.map((r) => [r.use_case_id, r]))
  const indexUpserts = nextIndex.filter((row) => {
    const prev = previousById.get(row.use_case_id)
    return !prev || prev.card_hash !== row.card_hash || !sameList(prev.related_ids, row.related_ids)
  })
  const nextIds = new Set(nextIndex.map((r) => r.use_case_id))
  const indexDeletes = previousIndex.map((r) => r.use_case_id).filter((id) => !nextIds.has(id))

  for (const event of events) {
    if (event.tbl === "use_cases") {
      const o = event.old
      const n = event.new
      const oVisible = !!o && isPublished(o.status)
      const nVisible = !!n && isPublished(n.status)
      tags.add(`uc:${event.row_id}`)
      if (oVisible) addTaxonomyTags(tags, o.industry, o.country)
      if (nVisible) addTaxonomyTags(tags, n.industry, n.country)
      const flipped = oVisible !== nVisible
      if (flipped || (oVisible && nVisible && industrySlug(o.industry) !== industrySlug(n.industry))) {
        tags.add("hub-counts")
      }
      const posts = postsByCase.get(event.row_id)
      if (posts) {
        const cardChanged =
          !!o && !!n && (o.title !== n.title || o.industry !== n.industry || o.country !== n.country || o.company_id !== n.company_id)
        if (flipped || cardChanged || !o || !n) for (const post of posts) tags.add(`blog-post:${post}`)
      }
    } else {
      for (const row of catalogRows) {
        if (row.company_id !== event.row_id) continue
        tags.add(`uc:${row.id}`)
        addTaxonomyTags(tags, row.industry, row.country)
        for (const post of postsByCase.get(row.id) ?? []) tags.add(`blog-post:${post}`)
      }
    }
  }

  return { tags: [...tags].sort(), indexUpserts, indexDeletes }
}
