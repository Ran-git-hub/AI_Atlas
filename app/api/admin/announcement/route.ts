import { NextResponse } from "next/server"
import { revalidateTag } from "next/cache"
import { updateAnnouncementContent } from "@/lib/data-announcement"
import { CACHE_TAGS, CACHE_TAG_LIFE } from "@/lib/cache-tags"
import { requireAdminApi } from "@/lib/admin-session"

export async function PATCH(request: Request) {
  const denied = await requireAdminApi(request)
  if (denied) return denied
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 })
  }

  const content = typeof body.content === "string" ? body.content : ""
  const result = await updateAnnouncementContent(content)
  // Every page carries the announcement in its HTML and GET /api/announcement is
  // cached, so without this a saved announcement would wait out the backstop.
  if (result.ok) revalidateTag(CACHE_TAGS.announcement, CACHE_TAG_LIFE)
  return NextResponse.json(result, { status: result.ok ? 200 : 500 })
}
