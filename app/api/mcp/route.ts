import { after } from "next/server"
import { createMcpHandler } from "mcp-handler"
import { buildCallRows, callStore, parseRpcMessages, writeCallLogs, type CallStore } from "@/lib/mcp/log"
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
    const messages = parseRpcMessages(body, request.headers)
      .filter((m) => m.method === "tools/call" || m.method === "initialize")
      .slice(0, 1)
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
