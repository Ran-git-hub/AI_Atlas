import { NextResponse } from "next/server"
import { getCachedCompaniesWithCoords, getCachedUseCasesWithCoords } from "@/lib/data"
import { buildSearchIndex } from "@/lib/slim-rows"

/**
 * The description texts the home page leaves out of its HTML, fetched by
 * HomeClient on the first search or panel open. Prerendered like the home page
 * and read from the same two caches, so it costs no extra Supabase read; the
 * row-event flush purges `catalog` on those caches, which regenerates this
 * response together with the page. The edge answers every other request.
 */
export const revalidate = 86400

export async function GET() {
  const [companies, useCases] = await Promise.all([
    getCachedCompaniesWithCoords(),
    getCachedUseCasesWithCoords(),
  ])
  return NextResponse.json(buildSearchIndex(companies, useCases))
}
