import { NextResponse } from "next/server"
import { getCachedLatestAtlasDataUpdateCetDisplay } from "@/lib/data"

/**
 * The footer's "Latest Data Update" for the cached detail pages, which read it
 * in the browser instead of printing it into their HTML. Cached like
 * /api/announcement, so the edge answers; one small ISR write a day, and the
 * use-cases purge reaches it through the data cache's tag.
 */
export const revalidate = 86400

export async function GET() {
  const value = await getCachedLatestAtlasDataUpdateCetDisplay()
  return NextResponse.json({ value })
}
