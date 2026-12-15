import { AsyncLocalStorage } from "node:async_hooks"
import { createHash } from "node:crypto"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

const MAX_MESSAGES = 10
export const CALLER_DAILY_LIMIT = 100
export const GLOBAL_DAILY_LIMIT = 1000
const MAX_STRING = 200
const MAX_ARGS_BYTES = 2048
const MAX_DEPTH = 4
const MAX_KEYS = 20
const MAX_ITEMS = 20
const CLIENT_INFO_KEY = "io.modelcontextprotocol/clientInfo"
const PROTOCOL_VERSION_KEY = "io.modelcontextprotocol/protocolVersion"

export type CallStatus = "ok" | "not_found" | "error"

export type CallOutcome = { tool: string; result_count: number | null; status: CallStatus }

export type CallStore = { outcomes: CallOutcome[] }

export const callStore = new AsyncLocalStorage<CallStore>()

export function recordOutcome(tool: string, resultCount: number | null, status: CallStatus = "ok") {
  callStore.getStore()?.outcomes.push({ tool, result_count: resultCount, status })
}

export type ParsedMessage = {
  method: string
  tool: string | null
  args: Record<string, unknown> | null
  client_name: string | null
  client_version: string | null
  protocol_version: string | null
}

export type McpCallRow = ParsedMessage & {
  result_count: number | null
  status: CallStatus
  duration_ms: number
  user_agent: string | null
  country: string | null
  caller_month_hash: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function noNul(value: string): string {
  return value.replaceAll("\u0000", "")
}

function str(value: unknown, max = MAX_STRING): string | null {
  return typeof value === "string" && value ? noNul(value).slice(0, max) || null : null
}

function cleanValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return noNul(value).slice(0, MAX_STRING)
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean" || value === null) return value
  if (depth >= MAX_DEPTH) return null
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => cleanValue(v, depth + 1))
  if (isRecord(value)) {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).slice(0, MAX_KEYS)) {
      const v = value[key]
      if (v === undefined || typeof v === "function") continue
      out[noNul(key).slice(0, 60)] = cleanValue(v, depth + 1)
    }
    return out
  }
  return null
}

export function sanitizeArgs(args: unknown): Record<string, unknown> | null {
  if (!isRecord(args)) return null
  const cleaned = cleanValue(args, 0) as Record<string, unknown>
  if (Buffer.byteLength(JSON.stringify(cleaned), "utf8") > MAX_ARGS_BYTES) return { _truncated: true }
  return cleaned
}

export function parseRpcMessages(bodyText: string, headers?: Headers): ParsedMessage[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(bodyText)
  } catch {
    return []
  }
  const list = Array.isArray(parsed) ? parsed.slice(0, MAX_MESSAGES) : [parsed]
  const headerVersion = str(headers?.get("mcp-protocol-version"), 40)
  const out: ParsedMessage[] = []
  for (const message of list) {
    if (!isRecord(message)) continue
    const method = str(message.method, 100)
    if (!method || method.startsWith("notifications/")) continue
    const params = isRecord(message.params) ? message.params : {}
    const meta = isRecord(params._meta) ? params._meta : {}
    const metaClient = isRecord(meta[CLIENT_INFO_KEY]) ? (meta[CLIENT_INFO_KEY] as Record<string, unknown>) : null
    const initClient = isRecord(params.clientInfo) ? params.clientInfo : null
    const client = initClient ?? metaClient
    const isCall = method === "tools/call"
    out.push({
      method,
      tool: isCall ? str(params.name, 100) : null,
      args: isCall ? sanitizeArgs(params.arguments) : null,
      client_name: str(client?.name, 100),
      client_version: str(client?.version, 50),
      protocol_version:
        str(params.protocolVersion, 40) ?? str(meta[PROTOCOL_VERSION_KEY], 40) ?? headerVersion,
    })
  }
  return out
}

export function callerIp(headers: Headers): string | null {
  const first = (name: string) => headers.get(name)?.split(",")[0]?.trim() || null
  return first("x-vercel-forwarded-for") ?? first("x-real-ip") ?? first("x-forwarded-for")
}

export function callerMonthHash(ip: string | null, now: Date): string | null {
  const salt = process.env.MCP_LOG_SALT
  if (!salt || !ip) return null
  const month = now.toISOString().slice(0, 7)
  return createHash("sha256").update(`${ip}|${month}|${salt}`).digest("hex")
}

export function buildCallRows(
  messages: ParsedMessage[],
  outcomes: CallOutcome[],
  headers: Headers,
  durationMs: number,
  responseOk = true,
): McpCallRow[] {
  const unused = [...outcomes]
  const common = {
    duration_ms: Math.round(durationMs),
    user_agent: str(headers.get("user-agent")),
    country: str(headers.get("x-vercel-ip-country"), 8),
    caller_month_hash: callerMonthHash(callerIp(headers), new Date()),
  }
  return messages.map((m) => {
    if (m.method !== "tools/call") {
      return { ...m, result_count: null, status: responseOk ? ("ok" as const) : ("error" as const), ...common }
    }
    const at = unused.findIndex((o) => o.tool === m.tool)
    if (at === -1) return { ...m, result_count: null, status: "error" as const, ...common }
    const [outcome] = unused.splice(at, 1)
    return { ...m, result_count: outcome.result_count, status: outcome.status, ...common }
  })
}

export async function writeCallLogs(rows: McpCallRow[]): Promise<void> {
  try {
    if (rows.length === 0) return
    if (process.env.MCP_LOG_DRY_RUN === "true") {
      console.error("[mcp-log-dry]", JSON.stringify(rows))
      return
    }
    const supabase = createServiceRoleClient()
    if (!supabase) {
      console.error("[mcp]", "log write skipped: service role client unavailable")
      return
    }
    const { error } = await supabase.from("AI_Atlas_Mcp_Calls").insert(rows)
    if (error) console.error("[mcp]", "log write failed", error.message)
  } catch (error) {
    console.error("[mcp]", "log write failed", error)
  }
}

export type QuotaResult = "ok" | "caller" | "global"

const QUOTA_BLOCK_MS = 60_000
const quotaBlocks = new Map<string, number>()

function blockedUntil(key: string, now: number): boolean {
  const until = quotaBlocks.get(key)
  if (until === undefined) return false
  if (until > now) return true
  quotaBlocks.delete(key)
  return false
}

export async function checkDailyQuota(headers: Headers, now = new Date()): Promise<QuotaResult> {
  if (process.env.MCP_LOG_DRY_RUN === "true") return "ok"
  const hash = callerMonthHash(callerIp(headers), now)
  const nowMs = now.getTime()
  if (blockedUntil("global", nowMs)) return "global"
  if (hash && blockedUntil(hash, nowMs)) return "caller"
  const result = await countDailyQuota(hash, now)
  if (result === "global") quotaBlocks.set("global", nowMs + QUOTA_BLOCK_MS)
  if (result === "caller" && hash) {
    if (quotaBlocks.size > 1000) quotaBlocks.clear()
    quotaBlocks.set(hash, nowMs + QUOTA_BLOCK_MS)
  }
  return result
}

async function countDailyQuota(hash: string | null, now: Date): Promise<QuotaResult> {
  const supabase = createServiceRoleClient()
  if (!supabase) return "ok"
  const since = `${now.toISOString().slice(0, 10)}T00:00:00Z`
  const countSince = (callerHash: string | null) => {
    const query = supabase.from("AI_Atlas_Mcp_Calls").select("id", { count: "exact", head: true }).gte("at", since)
    return callerHash ? query.eq("caller_month_hash", callerHash) : query
  }
  try {
    const [total, mine] = await Promise.all([countSince(null), hash ? countSince(hash) : null])
    if (total.error || mine?.error) {
      console.error("[mcp]", "quota check failed", total.error?.message ?? mine?.error?.message)
      return "ok"
    }
    if ((total.count ?? 0) >= GLOBAL_DAILY_LIMIT) return "global"
    if ((mine?.count ?? 0) >= CALLER_DAILY_LIMIT) return "caller"
    return "ok"
  } catch (error) {
    console.error("[mcp]", "quota check failed", error)
    return "ok"
  }
}
