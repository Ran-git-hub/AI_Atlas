import { NextResponse } from "next/server"
import { getCachedUseCaseView } from "@/lib/data"
import { checkUseCaseId } from "@/lib/use-case-id"

// Cached like /api/use-cases/[id], from the same entry: see that route.
export async function generateStaticParams() {
  return []
}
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
    return new Response(null, { status: 308, headers: { Location: `/api/use-cases/${checked.id}/related` } })
  }

  const view = await getCachedUseCaseView(checked.id)
  if (!view) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  return NextResponse.json({ related: view.related })
}
