import type { Metadata } from "next"
import { notFound } from "next/navigation"
import {
  getCachedUseCasesCatalogRows,
  getUseCaseCatalogRowById,
  toRelatedCard,
} from "@/lib/data"
import { requireAdminPage } from "@/lib/admin-session"
import { relatedUseCasesFor } from "@/lib/related-use-cases"
import { isUseCasePublished } from "@/lib/types"
import { getCachedIndustrySummaries, slugifyTaxonomyValue } from "@/lib/data-industries"
import { getCachedCountrySummaries } from "@/lib/data-countries"
import { UseCaseDetail } from "@/app/use-cases/[id]/use-case-detail"

export const metadata: Metadata = {
  title: "Use case preview",
  robots: { index: false, follow: false },
}

/**
 * The full case page for any status but archived, so an admin can read a
 * pending case before publishing it. The public page shows published cases
 * only, because it is cached and so cannot read the admin session.
 */
export default async function AdminUseCasePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const row = await getUseCaseCatalogRowById(id)
  if (!row) notFound()
  const [catalogRows, industries, countries] = await Promise.all([
    getCachedUseCasesCatalogRows(),
    getCachedIndustrySummaries(),
    getCachedCountrySummaries(),
  ])
  const published = catalogRows.filter(isUseCasePublished)
  const related = relatedUseCasesFor(row, published).map((item) => toRelatedCard(item.row))
  // A pending case can carry an industry or country that has no hub yet.
  const industrySlug = slugifyTaxonomyValue(row.industry?.trim() ?? "")
  const countrySlug = slugifyTaxonomyValue(row.country?.trim() ?? "")
  return (
    <UseCaseDetail
      row={row}
      related={related}
      hasIndustryHub={industrySlug !== "" && industries.some((item) => item.slug === industrySlug)}
      hasCountryHub={countrySlug !== "" && countries.some((item) => item.slug === countrySlug)}
    />
  )
}
