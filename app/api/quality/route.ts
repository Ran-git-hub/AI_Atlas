import { NextResponse } from "next/server"
import { getCachedQualityReport } from "@/lib/quality-report"

export const revalidate = 3600

export async function GET() {
  return NextResponse.json(await getCachedQualityReport())
}
