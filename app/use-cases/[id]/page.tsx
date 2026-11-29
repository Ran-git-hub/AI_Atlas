import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"
import { getUseCaseCatalogRowById } from "@/lib/data"
import { isUseCasePublished, useCaseDisplayName } from "@/lib/types"
import { pageMetadata } from "@/lib/page-metadata"
import { UseCaseDetail } from "./use-case-detail"

type UseCaseDetailPageProps = {
  params: Promise<{ id: string }>
}

/**
 * Rendered on first visit and then served from the cache, instead of rendered
 * per request; per-request rendering of ~700 case pages was the bulk of the
 * project's Fluid Active CPU. Purged with CACHE_TAGS.useCases, else daily.
 */
export async function generateStaticParams() {
  return []
}
export const revalidate = 86400

/**
 * The row the public may see. An unpublished case has not been through human
 * review, so it gets the same 404 as an id that does not exist; admins review
 * it in /admin. Reading the admin cookie here would make every case page render
 * per request. Memoised so the metadata and the page share one lookup.
 */
const getViewableRow = cache(async (id: string) => {
  const row = await getUseCaseCatalogRowById(id)
  return row && isUseCasePublished(row) ? row : null
})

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
  const row = await getViewableRow(id)
  if (!row) return { title: "Use case" }
  const title = useCaseDisplayName(row)
  const desc = row.description?.trim()
  const description = desc
    ? trimMetaDescription(desc)
    : `${title} — explore this AI use case in the AI Atlas catalog.`
  // Without these the root layout's homepage canonical/openGraph are inherited,
  // so every use case page reports itself as a duplicate of the homepage and
  // shares as a generic "AI Atlas" card. The image comes from this route's
  // opengraph-image.tsx unless the record carries its own.
  return pageMetadata({
    title,
    description,
    path: `/use-cases/${encodeURIComponent(row.id)}`,
    image: row.image_url,
    type: "article",
    publishedTime: row.created_at ?? undefined,
  })
}

export default async function UseCaseDetailPage({ params }: UseCaseDetailPageProps) {
  const { id } = await params
  const row = await getViewableRow(id)
  if (!row) notFound()
  return <UseCaseDetail row={row} />
}
