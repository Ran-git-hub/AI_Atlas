import { NextResponse } from "next/server"
import { updateBlogVisibility } from "@/lib/data-blog"
import { hasAdminSession } from "@/lib/admin-session"

/**
 * Session only, no machine token: a human decides what is visible.
 * No revalidateTag here: the table's trigger queues the change for the scheduled cache refresh.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await hasAdminSession())) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  const { id } = await params

  let body: { isVisible?: unknown } | null
  try {
    body = (await request.json()) as { isVisible?: unknown } | null
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 })
  }
  if (typeof body?.isVisible !== "boolean") {
    return NextResponse.json({ ok: false, error: "isVisible must be true or false" }, { status: 400 })
  }

  const result = await updateBlogVisibility(id, body.isVisible)
  return NextResponse.json(result, { status: result.ok ? 200 : 400 })
}
