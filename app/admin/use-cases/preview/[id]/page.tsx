import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getUseCaseCatalogRowById } from "@/lib/data"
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
  const { id } = await params
  const row = await getUseCaseCatalogRowById(id)
  if (!row) notFound()
  return <UseCaseDetail row={row} />
}
