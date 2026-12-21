import { revalidateTag } from "next/cache"
import { CACHE_TAGS, CACHE_TAG_LIFE } from "@/lib/cache-tags"
import { NextResponse } from "next/server"
import { updateNewsCategory, updateNewsStatus } from "@/lib/data-news"
import { isNewsTopic } from "@/lib/news-topics"
import { requireAdminApi } from "@/lib/admin-session"

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireAdminApi(request)
  if (denied) return denied
  const { id } = await params
  if (!id) {
    return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 })
  }

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 })
  }

  if ("category" in body) {
    const category = body.category
    if (category !== null && !isNewsTopic(category)) {
      return NextResponse.json({ ok: false, error: "Invalid category" }, { status: 400 })
    }
    const result = await updateNewsCategory(id, category)
    if (result.ok) revalidateTag(CACHE_TAGS.news, CACHE_TAG_LIFE)
    return NextResponse.json(result, { status: result.ok ? 200 : 400 })
  }

  const status = typeof body.status === "string" ? body.status.trim() : ""
  if (!status) {
    return NextResponse.json({ ok: false, error: "Missing status" }, { status: 400 })
  }

  const result = await updateNewsStatus(id, status)
  if (result.ok) revalidateTag(CACHE_TAGS.news, CACHE_TAG_LIFE)
  return NextResponse.json(result, { status: result.ok ? 200 : 400 })
}
