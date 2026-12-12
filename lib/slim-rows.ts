import type { CompanyWithCoords, UseCaseCatalogRow, UseCaseWithCoords } from "@/lib/types"

/**
 * What the prerendered home and /use-cases pages hand to the browser.
 *
 * Every prop of a client component is written into the page twice (the HTML
 * and the RSC payload), so each byte here costs two in the ISR entry and in
 * Fast Origin Transfer. The cached rows stay whole: these only shape the prop.
 *
 * - Null fields are dropped. The mappers write seven always-null columns per
 *   use case (name, sector, location, website_url, reference_url, image_url,
 *   updated_at), and every reader already treats absent and null alike.
 * - The home page drops both description texts (~0.74 MB of its ~1.7 MB). They
 *   are only read by search and by the detail panels, and HomeClient merges
 *   them back from /api/search-index on the first search or panel open.
 * - The raw latitude/longitude columns repeat lat/lng on companies.
 * - The catalogue table never reads lat/lng.
 */
function dropNulls<T extends object>(row: T): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (value !== null && value !== undefined) out[key] = value
  }
  return out as T
}

export function slimHomeCompany(company: CompanyWithCoords): CompanyWithCoords {
  const { description: _description, latitude: _lat, longitude: _lng, ...rest } =
    company as CompanyWithCoords & { latitude?: unknown; longitude?: unknown }
  return dropNulls(rest)
}

export function slimHomeUseCase(useCase: UseCaseWithCoords): UseCaseWithCoords {
  const { description: _description, ...rest } = useCase
  return dropNulls(rest)
}

export function slimCatalogRow(row: UseCaseCatalogRow): UseCaseCatalogRow {
  const { lat: _lat, lng: _lng, ...rest } = row
  return dropNulls(rest)
}

/** The texts the home page leaves out, keyed by id. Served by /api/search-index. */
export type SearchIndex = {
  companies: Record<string, string>
  useCases: Record<string, string>
}

export function buildSearchIndex(
  companies: CompanyWithCoords[],
  useCases: UseCaseWithCoords[],
): SearchIndex {
  const index: SearchIndex = { companies: {}, useCases: {} }
  for (const c of companies) if (c.description) index.companies[c.id] = c.description
  for (const u of useCases) if (u.description) index.useCases[u.id] = u.description
  return index
}
