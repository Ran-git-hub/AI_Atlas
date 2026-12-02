import type {
  WeeklyReportCaseRef,
  WeeklyReportContent,
  WeeklyReportDataContext,
  WeeklyReportNewsItem,
  WeeklyReportPick,
} from "@/lib/types-weekly-report"

type Obj = Record<string, unknown>

const asObj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const asStr = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const asObjs = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(asObj) : [])

const asCount = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isInteger(n) ? n : 0
}

const isHttpUrl = (v: string): boolean => {
  try {
    const u = new URL(v)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
}

function readPick(raw: unknown): WeeklyReportPick | null {
  const o = asObj(raw)
  const id = asStr(o.use_case_id) || asStr(o.id)
  const title = asStr(o.title)
  if (!id || !title) return null
  return {
    id,
    title,
    company: asStr(o.company),
    country: asStr(o.country),
    industry: asStr(o.industry),
    editorial: asStr(o.editorial),
  }
}

function readCaseRefs(raw: unknown): WeeklyReportCaseRef[] {
  return asObjs(raw)
    .map((o) => ({ id: asStr(o.id), title: asStr(o.title), country: asStr(o.country) }))
    .filter((r) => r.id && r.title)
}

function readDataContext(raw: unknown): WeeklyReportDataContext {
  const o = asObj(raw)
  return {
    sameCompanyUCs: readCaseRefs(o.sameCompanyUCs),
    sameIndustryUCs: readCaseRefs(o.sameIndustryUCs),
    multiDeploymentPattern: asObjs(o.multiDeploymentPattern)
      .map((m) => ({ companyName: asStr(m.company_name), publishedUCsLast90d: asCount(m.publishedUCsLast90d) }))
      .filter((m) => m.companyName && m.publishedUCsLast90d >= 3),
  }
}

function readNews(raw: unknown): WeeklyReportNewsItem[] {
  return asObjs(raw)
    .map((o) => ({
      id: asStr(o.id),
      title: asStr(o.title),
      url: asStr(o.url),
      sourceName: asStr(o.source_name),
      publishedAt: asStr(o.published_at),
    }))
    .filter((n) => n.title && isHttpUrl(n.url))
}

/**
 * Reads only the public fields of a weekly report. Older posts also carried ops
 * fields (systemHealth, agentMetrics, searchStrategy, dataQuality, observations,
 * nextSteps); those belong in AI_Atlas_Weekly_Reports_Admin and are dropped here
 * so they never reach the public page.
 */
export function normalizeWeeklyReportContent(raw: unknown): WeeklyReportContent {
  const o = asObj(raw)
  const ov = asObj(o.overview)

  return {
    overview: {
      newUseCases: Number(ov.newUseCases) || 0,
      newCompanies: Number(ov.newCompanies) || 0,
      countriesCount: Number(ov.countriesCount) || 0,
      industriesCount: Number(ov.industriesCount) || 0,
    },
    highlights: Array.isArray(o.highlights) ? (o.highlights as WeeklyReportContent["highlights"]) : [],
    trends: Array.isArray(o.trends) ? (o.trends as WeeklyReportContent["trends"]) : [],
    pick: readPick(o.pick),
    dataContext: readDataContext(o.dataContext),
    relatedNews: readNews(o.relatedNews),
  }
}
