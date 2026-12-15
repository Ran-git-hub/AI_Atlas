import { after } from "next/server"
import { createMcpHandler } from "mcp-handler"
import {
  CALLER_DAILY_LIMIT,
  GLOBAL_DAILY_LIMIT,
  buildCallRows,
  callStore,
  checkDailyQuota,
  parseRpcMessages,
  writeCallLogs,
  type CallStore,
} from "@/lib/mcp/log"
import { registerAtlasTools } from "@/lib/mcp/tools"

export const maxDuration = 15

const MAX_BODY_BYTES = 16 * 1024

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Authorization",
}

const mcpHandler = createMcpHandler(registerAtlasTools, {
  serverInfo: { name: "ai-atlas", version: "1.0.0" },
})

function jsonError(status: number, error: string, extra?: Record<string, string>) {
  return Response.json({ error }, { status, headers: { ...CORS_HEADERS, ...extra } })
}

async function readBodyCapped(request: Request): Promise<string | null> {
  const declared = request.headers.get("content-length")
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) return null
  if (!request.body) return ""
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function firstRpcId(body: string): string | number | null {
  try {
    const parsed: unknown = JSON.parse(body)
    const first: unknown = Array.isArray(parsed) ? parsed[0] : parsed
    const id = typeof first === "object" && first !== null ? (first as { id?: unknown }).id : null
    return typeof id === "string" || typeof id === "number" ? id : null
  } catch {
    return null
  }
}

function rpcError(status: number, id: string | number | null, message: string, extra?: Record<string, string>) {
  return Response.json(
    { jsonrpc: "2.0", id, error: { code: -32000, message } },
    { status, headers: { ...CORS_HEADERS, ...extra } },
  )
}

function secondsUntilUtcMidnight(now: Date): number {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  return Math.max(1, Math.ceil((midnight - now.getTime()) / 1000))
}

async function handlePost(request: Request, body: string): Promise<Response> {
  const headers = new Headers(request.headers)
  headers.delete("content-length")
  headers.delete("transfer-encoding")
  const forwarded = new Request(request.url, { method: "POST", headers, body })
  const response = await mcpHandler(forwarded)
  const out = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) out.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: out })
}

async function handle(request: Request): Promise<Response> {
  if (process.env.MCP_DISABLED === "true") {
    return jsonError(503, "MCP server is temporarily disabled")
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }
  if (request.method !== "POST") {
    return jsonError(405, "Method not allowed", { Allow: "POST, OPTIONS" })
  }
  try {
    const body = await readBodyCapped(request)
    if (body === null) return jsonError(413, "Request body too large")
    if (body.trimStart().startsWith("[")) {
      return rpcError(400, null, "Batch requests are not supported. Send one JSON-RPC message per request.")
    }
    const counted = parseRpcMessages(body, request.headers).filter(
      (m) => m.method === "tools/call" || m.method === "initialize",
    )
    if (counted.length > 1) {
      return rpcError(400, firstRpcId(body), "Send one tool call per request.")
    }
    const messages = counted
    if (messages.length > 0) {
      const quota = await checkDailyQuota(request.headers)
      if (quota !== "ok") {
        const now = new Date()
        const message =
          quota === "caller"
            ? `Daily limit reached: ${CALLER_DAILY_LIMIT} calls per IP address per day. Try again after 00:00 UTC.`
            : `The AI Atlas MCP server has reached its limit of ${GLOBAL_DAILY_LIMIT.toLocaleString("en-US")} calls for today. Try again after 00:00 UTC.`
        return rpcError(429, firstRpcId(body), message, { "Retry-After": String(secondsUntilUtcMidnight(now)) })
      }
    }
    const startedAt = Date.now()
    const store: CallStore = { outcomes: [] }
    const response = await callStore.run(store, () => handlePost(request, body))
    if (messages.length > 0) {
      after(() =>
        writeCallLogs(buildCallRows(messages, store.outcomes, request.headers, Date.now() - startedAt, response.ok)),
      )
    }
    return response
  } catch (error) {
    console.error("[mcp]", "request failed", error)
    return jsonError(500, "Internal error")
  }
}

export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
}
