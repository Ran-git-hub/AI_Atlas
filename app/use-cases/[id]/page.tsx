import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"
import { cache } from "react"
import { getCachedUseCaseView } from "@/lib/data"
import { checkUseCaseId } from "@/lib/use-case-id"
import { useCaseDisplayName } from "@/lib/types"
import { pageMetadata } from "@/lib/page-metadata"
import { viewFingerprint } from "@/lib/view-fingerprint"
import { UseCaseDetail } from "./use-case-detail"

type UseCaseDetailPageProps = {
  params: Promise<{ id: string }>
}

/**
 * Rendered on first visit and then served from the cache, instead of rendered
 * per request; per-request rendering of ~700 case pages was the bulk of the
 * project's Fluid Active CPU. Reads only the keyed getCachedUseCaseView, so the
 * page carries its own `uc:<id>` tag and is purged by that tag alone; the
 * 15-day revalidate is a backstop.
 */
export async function generateStaticParams() {
  return []
}
// Next needs a literal here; keep in step with DETAIL_REVALIDATE_SECONDS.
export const revalidate = 1296000

/**
 * The row the public may see. An unpublished case has not been through human
 * review, so it gets the same 404 as an id that does not exist; admins review
 * it in /admin. Reading the admin cookie here would make every case page render
 * per request. Memoised so the metadata and the page share one lookup.
 */
const getViewableView = cache((id: string) => getCachedUseCaseView(id))

function trimMetaDescription(text: string, max = 155): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(" ")
  const body = lastSpace > 0 ? cut.slice(0, lastSpace) : cut
  return `${body.replace(/[\s,;:.—-]+$/, "")}…`
}

export async function generateMetadata({
  params,
}: UseCaseDetailPageProps): Promise<Metadata> {
  const { id } = await params
  const checked = checkUseCaseId(id)
  if (checked.kind === "invalid") notFound()
  if (checked.kind === "redirect") permanentRedirect(`/use-cases/${checked.id}`)
  const view = await getViewableView(id)
  if (!view) notFound()
  const { row } = view
  const title = useCaseDisplayName(row)
  const desc = row.description?.trim()
  const description = desc
    ? trimMetaDescription(desc)
    : `${title} — explore this AI use case in the AI Atlas catalog.`
  // Without these the root layout's homepage canonical/openGraph are inherited,
  // so every use case page reports itself as a duplicate of the homepage and
  // shares as a generic "AI Atlas" card. The image comes from this route's
  // opengraph-image.tsx unless the record carries its own.
  return {
    ...pageMetadata({
      title,
      description,
      path: `/use-cases/${encodeURIComponent(row.id)}`,
      image: row.image_url,
      type: "article",
      publishedTime: row.created_at ?? undefined,
    }),
    other: { "atlas-view": viewFingerprint(view) },
  }
}

export default async function UseCaseDetailPage({ params }: UseCaseDetailPageProps) {
  const { id } = await params
  const checked = checkUseCaseId(id)
  if (checked.kind === "invalid") notFound()
  if (checked.kind === "redirect") permanentRedirect(`/use-cases/${checked.id}`)
  const view = await getViewableView(id)
  if (!view) notFound()
  const { row, related } = view
  return (
    <UseCaseDetail
      row={row}
      related={related}
      hasIndustryHub={Boolean(row.industry?.trim())}
      hasCountryHub={Boolean(row.country?.trim())}
    />
  )
}
