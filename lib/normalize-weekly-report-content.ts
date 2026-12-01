import type { WeeklyReportContent } from "@/lib/types-weekly-report"

/**
 * Reads only the public fields of a weekly report. Older posts also carry ops
 * fields (systemHealth, agentMetrics, searchStrategy, dataQuality, observations,
 * nextSteps); those belong in AI_Atlas_Weekly_Reports_Admin and are dropped here
 * so they never reach the public page.
 */
export function normalizeWeeklyReportContent(raw: unknown): WeeklyReportContent {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const ov = o.overview && typeof o.overview === "object" ? (o.overview as Record<string, unknown>) : {}

  return {
    overview: {
      newUseCases: Number(ov.newUseCases) || 0,
      newCompanies: Number(ov.newCompanies) || 0,
      countriesCount: Number(ov.countriesCount) || 0,
      industriesCount: Number(ov.industriesCount) || 0,
    },
    highlights: Array.isArray(o.highlights) ? (o.highlights as WeeklyReportContent["highlights"]) : [],
    trends: Array.isArray(o.trends) ? (o.trends as WeeklyReportContent["trends"]) : [],
  }
}
