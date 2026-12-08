import { getCachedLatestAtlasDataUpdateCetDisplay } from "@/lib/data"
import { getCachedQualityReport } from "@/lib/quality-report"
import { QualityDashboard } from "./quality-dashboard"
import { pageMetadata } from "@/lib/page-metadata"

export const revalidate = 3600

export const metadata = pageMetadata({
  title: "Data Quality - AI Atlas",
  description: "Live AI Atlas data quality dashboard",
  path: "/quality",
})

export default async function QualityPage() {
  const [latestDataUpdateCet, initialData] = await Promise.all([
    getCachedLatestAtlasDataUpdateCetDisplay(),
    getCachedQualityReport(),
  ])

  return <QualityDashboard latestDataUpdateCet={latestDataUpdateCet} initialData={initialData} />
}
