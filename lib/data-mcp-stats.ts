import { callerIp, callerMonthHash, CALLER_DAILY_LIMIT, GLOBAL_DAILY_LIMIT } from "@/lib/mcp/log"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

const PAGE_SIZE = 1000
const MAX_ROWS = 15_000
const WINDOW_DAYS = 30
const DAY_MS = 86_400_000
/** Longest list rendered under "Show all": keeps the page well under Vercel's 4.5 MB response cap. */
const MAX_LIST = 100

type CallStatus = "ok" | "not_found" | "error"

interface McpRow {
  id: number
  at: string
  method: string
  tool: string | null
  args: Record<string, unknown> | null
  result_count: number | null
  status: CallStatus
  duration_ms: number | null
  client_name: string | null
  country: string | null
  user_agent: string | null
  caller_month_hash: string | null
}

export interface McpShare {
  key: string
  label: string
  count: number
}

export interface McpQueryRow {
  tool: string
  text: string
  count: number
  avgResults: number | null
}

export interface McpProblemRow {
  tool: string
  text: string
  kind: "zero results" | "not found" | "error"
  count: number
}

export interface McpRecentRow {
  id: number
  at: string
  tool: string
  args: string
  resultCount: number | null
  status: CallStatus
  durationMs: number | null
  country: string | null
  caller: string | null
}

export interface McpStats {
  quotaToday: number
  quotaLimit: number
  callerLimit: number
  toolCalls: number
  statusCounts: Record<CallStatus, number>
  callers: number
  topCaller: { hash: string; count: number; isYou: boolean } | null
  daily: Array<{ day: string; calls: number }>
  tools: McpShare[]
  clients: McpShare[]
  clientsTotal: number
  countries: McpShare[]
  countriesTotal: number
  countriesDistinct: number
  topQueries: McpQueryRow[]
  problems: McpProblemRow[]
  recent: McpRecentRow[]
  excludedByAgent: number
  excludedByNetwork: number
  clientsDistinct: number
  queriesDistinct: number
  problemsDistinct: number
  includeAll: boolean
  rowsRead: number
  truncatedFrom: string | null
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7)
}

// Bidi overrides and zero-width characters let a caller make one name look like another.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g

function visible(text: string): string {
  return text.replace(INVISIBLE, "")
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function argText(args: Record<string, unknown> | null): string | null {
  if (!args) return null
  for (const key of ["query", "industry", "country", "slug"]) {
    const value = args[key]
    if (typeof value !== "string") continue
    const text = visible(value).trim().toLowerCase()
    if (text) return text
  }
  return null
}

function argSummary(args: Record<string, unknown> | null): string {
  if (!args) return ""
  const entries = Object.entries(args)
  return entries.length ? clip(visible(JSON.stringify(args)), 80) : ""
}

function tally(values: string[]): McpShare[] {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

async function readRows(since: string): Promise<McpRow[] | null> {
  const supabase = createServiceRoleClient()
  if (!supabase) return null
  const rows: McpRow[] = []
  while (rows.length < MAX_ROWS) {
    const size = Math.min(PAGE_SIZE, MAX_ROWS - rows.length)
    let query = supabase
      .from("AI_Atlas_Mcp_Calls")
      .select("id, at, method, tool, args, result_count, status, duration_ms, client_name, country, user_agent, caller_month_hash")
      .gte("at", since)
      .order("id", { ascending: false })
    const last = rows[rows.length - 1]
    if (last) query = query.lt("id", last.id)
    const { data, error } = await query.limit(size)
    if (error) {
      console.error("[mcp-stats] read failed:", error.message)
      return null
    }
    const page = (data ?? []) as McpRow[]
    rows.push(...page)
    if (page.length < size) break
  }
  return rows
}

export async function getMcpStats(requestHeaders: Headers, includeAll: boolean): Promise<McpStats | null> {
  const supabase = createServiceRoleClient()
  if (!supabase) return null

  const now = new Date()
  const today = utcDay(now)
  const todayStart = `${today}T00:00:00Z`
  const windowStart = new Date(Date.parse(todayStart) - (WINDOW_DAYS - 1) * DAY_MS)
  const since = windowStart.toISOString()

  const [quota, rows] = await Promise.all([
    supabase.from("AI_Atlas_Mcp_Calls").select("id", { count: "exact", head: true }).gte("at", todayStart),
    readRows(since),
  ])
  if (quota.error) {
    console.error("[mcp-stats] quota count failed:", quota.error.message)
    return null
  }
  if (!rows) return null

  const ip = callerIp(requestHeaders)
  const ownHashes = new Set<string>()
  const months = new Set<string>()
  for (let i = 0; i < WINDOW_DAYS; i++) months.add(monthKey(new Date(windowStart.getTime() + i * DAY_MS)))
  for (const month of months) {
    const hash = callerMonthHash(ip, new Date(`${month}-01T00:00:00Z`))
    if (hash) ownHashes.add(hash)
  }

  const todayCounts = new Map<string, number>()
  for (const r of rows) {
    if (r.at.slice(0, 10) === today && r.caller_month_hash) {
      todayCounts.set(r.caller_month_hash, (todayCounts.get(r.caller_month_hash) ?? 0) + 1)
    }
  }
  let topCaller: McpStats["topCaller"] = null
  for (const [hash, count] of todayCounts) {
    if (!topCaller || count > topCaller.count) topCaller = { hash, count, isYou: ownHashes.has(hash) }
  }

  const isTestAgent = (r: McpRow) => (r.user_agent ?? "").startsWith("ccx-")
  const isOwnNetwork = (r: McpRow) => r.caller_month_hash !== null && ownHashes.has(r.caller_month_hash)
  const isOwn = (r: McpRow) => isTestAgent(r) || isOwnNetwork(r)
  const kept = includeAll ? rows : rows.filter((r) => !isOwn(r))
  const calls = kept.filter((r) => r.method === "tools/call")

  const statusCounts: Record<CallStatus, number> = { ok: 0, not_found: 0, error: 0 }
  for (const r of calls) if (r.status in statusCounts) statusCounts[r.status] += 1

  const perDay = new Map<string, number>()
  for (let i = 0; i < WINDOW_DAYS; i++) perDay.set(utcDay(new Date(windowStart.getTime() + i * DAY_MS)), 0)
  for (const r of calls) {
    const day = r.at.slice(0, 10)
    if (perDay.has(day)) perDay.set(day, (perDay.get(day) ?? 0) + 1)
  }

  const queryGroups = new Map<string, { tool: string; text: string; count: number; resultSum: number; resultN: number }>()
  const problemGroups = new Map<string, McpProblemRow>()
  for (const r of calls) {
    const tool = r.tool ?? "unknown"
    const text = argText(r.args)
    if (text) {
      const key = `${tool}\u0000${text}`
      const g = queryGroups.get(key) ?? { tool, text: clip(text, 80), count: 0, resultSum: 0, resultN: 0 }
      g.count += 1
      if (r.result_count !== null) {
        g.resultSum += r.result_count
        g.resultN += 1
      }
      queryGroups.set(key, g)
    }
    const kind: McpProblemRow["kind"] | null =
      r.status === "error" ? "error" : r.status === "not_found" ? "not found" : r.result_count === 0 ? "zero results" : null
    if (kind) {
      const label = text ? clip(text, 80) : argSummary(r.args) || "(no arguments)"
      const key = `${tool}\u0000${label}\u0000${kind}`
      const g = problemGroups.get(key) ?? { tool, text: label, kind, count: 0 }
      g.count += 1
      problemGroups.set(key, g)
    }
  }

  const initClients = tally(kept.filter((r) => r.method === "initialize").map((r) => visible(r.client_name ?? "").trim() || "Unknown"))
  const allCountries = tally(calls.map((r) => r.country ?? "unknown"))

  const lastRow = rows[rows.length - 1]
  const truncatedFrom = rows.length >= MAX_ROWS && lastRow ? lastRow.at.slice(0, 10) : null

  return {
    quotaToday: quota.count ?? 0,
    quotaLimit: GLOBAL_DAILY_LIMIT,
    callerLimit: CALLER_DAILY_LIMIT,
    toolCalls: calls.length,
    statusCounts,
    callers: new Set(calls.map((r) => r.caller_month_hash).filter((h): h is string => h !== null)).size,
    topCaller,
    daily: [...perDay.entries()].map(([day, count]) => ({ day, calls: count })),
    tools: tally(calls.map((r) => r.tool ?? "unknown")),
    clients: initClients.slice(0, MAX_LIST),
    clientsDistinct: initClients.length,
    clientsTotal: initClients.reduce((sum, c) => sum + c.count, 0),
    countries: allCountries.slice(0, MAX_LIST),
    countriesTotal: calls.length,
    countriesDistinct: allCountries.length,
    topQueries: [...queryGroups.values()]
      .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
      .slice(0, MAX_LIST)
      .map((g) => ({
        tool: g.tool,
        text: g.text,
        count: g.count,
        avgResults: g.resultN ? g.resultSum / g.resultN : null,
      })),
    queriesDistinct: queryGroups.size,
    problems: [...problemGroups.values()]
      .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
      .slice(0, MAX_LIST),
    problemsDistinct: problemGroups.size,
    recent: kept.slice(0, 50).map((r) => ({
      id: r.id,
      at: r.at,
      tool: r.method === "tools/call" ? (r.tool ?? "unknown") : r.method,
      args: argSummary(r.args),
      resultCount: r.result_count,
      status: r.status,
      durationMs: r.duration_ms,
      country: r.country,
      caller: r.caller_month_hash ? r.caller_month_hash.slice(0, 8) : null,
    })),
    excludedByAgent: includeAll ? 0 : rows.filter(isTestAgent).length,
    excludedByNetwork: includeAll ? 0 : rows.filter((r) => !isTestAgent(r) && isOwnNetwork(r)).length,
    includeAll,
    rowsRead: rows.length,
    truncatedFrom,
  }
}
