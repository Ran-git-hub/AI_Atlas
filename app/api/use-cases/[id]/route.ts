import { NextResponse } from "next/server"
import { getCachedUseCaseView } from "@/lib/data"
import { checkUseCaseId } from "@/lib/use-case-id"

/**
 * Served from the cache, like the case page: it never reads the request, so one
 * response per id is shared by every visitor and purged with the page by the
 * `uc:<id>` tag. The admin detail modal reads /api/admin/use-cases/[id], which
 * also returns unpublished and archived rows.
 */
export async function generateStaticParams() {
  return []
}
// Next needs a literal here; keep in step with DETAIL_REVALIDATE_SECONDS.
export const revalidate = 1296000

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: rawId } = await context.params
  const checked = checkUseCaseId(rawId)
  if (checked.kind === "invalid") {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  if (checked.kind === "redirect") {
    return new Response(null, { status: 308, headers: { Location: `/api/use-cases/${checked.id}` } })
  }

  // Unpublished cases have not been through human review, so the public gets a
  // 404 for them exactly as for an id that does not exist.
  const view = await getCachedUseCaseView(checked.id)
  if (!view) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  return NextResponse.json(view.row)
}
