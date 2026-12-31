import { NextResponse } from "next/server"
import { updateBlogVisibility } from "@/lib/data-blog"
import { requireAdminApi } from "@/lib/admin-session"

/** No revalidateTag here: the table's trigger queues the change for the scheduled cache refresh. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireAdminApi(request)
  if (denied) return denied
  const { id } = await params

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 })
  }
  if (typeof body.isVisible !== "boolean") {
    return NextResponse.json({ ok: false, error: "isVisible must be true or false" }, { status: 400 })
  }

  const result = await updateBlogVisibility(id, body.isVisible)
  return NextResponse.json(result, { status: result.ok ? 200 : 400 })
}
