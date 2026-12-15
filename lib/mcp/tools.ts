import { z } from "zod"
import type { McpServer } from "@modelcontextprotocol/server"
import { getCachedUseCaseView, getCachedUseCasesCatalogRows } from "@/lib/data"
import { checkUseCaseId } from "@/lib/use-case-id"
import type { UseCaseCatalogRow } from "@/lib/types"

const SITE_ORIGIN = "https://ai-atlas.app"
const DEFAULT_LIMIT = 10
const MAX_LIMIT = 20
const MAX_QUERY_LENGTH = 200
const MAX_CONTENT_CHARS = 8000
const MAX_RELATED = 6
const MAX_INDUSTRY_HINTS = 5

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

const atlasUrl = (id: string) => `${SITE_ORIGIN}/use-cases/${id}`

const searchInput = z.object({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Keywords matched case-insensitively against title, summary, company, industry, country and city. Max 200 characters."),
  industry: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Industry name, case-insensitive substring match (for example 'bank' matches 'Banks')."),
  country: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Country name, case-insensitive substring match."),
  since: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => !Number.isNaN(Date.parse(v)), "Not a valid date")
    .optional()
    .describe("Only cases added to the Atlas on or after this date (YYYY-MM-DD)."),
  limit: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Number of results to return. Default 10, values above 20 are reduced to 20."),
})

const detailInput = z.object({
  ids: z
    .array(z.string())
    .min(1)
    .max(3)
    .describe("One to three use case ids (UUIDs) taken from search_use_cases results."),
})

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase()
}

function createdDate(row: UseCaseCatalogRow): string {
  return (row.created_at ?? "").slice(0, 10)
}

function createdTime(row: UseCaseCatalogRow): number {
  const t = Date.parse(row.created_at ?? "")
  return Number.isNaN(t) ? 0 : t
}

function summarizeRow(row: UseCaseCatalogRow) {
  return {
    id: row.id,
    title: row.title ?? null,
    company: row.company_name ?? null,
    industry: row.industry ?? null,
    country: row.country ?? null,
    city: row.city ?? null,
    summary: row.description ?? null,
    created_at: row.created_at ?? null,
    source_url: row.url ?? null,
    atlas_url: atlasUrl(row.id),
  }
}

function tokens(value: string): string[] {
  return value.split(/[^a-z0-9]+/).filter((t) => t.length >= 3)
}

function closestIndustries(wanted: string, rows: UseCaseCatalogRow[]): string[] {
  const names = new Set<string>()
  for (const row of rows) {
    const name = row.industry?.trim()
    if (name) names.add(name)
  }
  const wantedNorm = norm(wanted)
  const wantedTokens = tokens(wantedNorm)
  const scored: { name: string; score: number }[] = []
  for (const name of names) {
    const n = norm(name)
    let score = 0
    if (n.includes(wantedNorm) || wantedNorm.includes(n)) score += 10
    const nameTokens = tokens(n)
    for (const t of wantedTokens) {
      if (nameTokens.some((nt) => nt === t)) score += 3
      else if (nameTokens.some((nt) => nt.includes(t) || t.includes(nt))) score += 1
    }
    if (score > 0) scored.push({ name, score })
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return scored.slice(0, MAX_INDUSTRY_HINTS).map((s) => s.name)
}

async function runSearch(input: z.infer<typeof searchInput>) {
  const rows = await getCachedUseCasesCatalogRows()
  const query = norm(input.query)
  const industry = norm(input.industry)
  const country = norm(input.country)
  const limit = Math.min(input.limit ?? DEFAULT_LIMIT, MAX_LIMIT)

  const matches: { row: UseCaseCatalogRow; titleHit: boolean }[] = []
  for (const row of rows) {
    if (industry && !norm(row.industry).includes(industry)) continue
    if (country && !norm(row.country).includes(country)) continue
    if (input.since && createdDate(row) < input.since) continue
    let titleHit = false
    if (query) {
      titleHit = norm(row.title).includes(query)
      const haystack = [row.title, row.description, row.company_name, row.industry, row.country, row.city]
        .map(norm)
        .join("\n")
      if (!haystack.includes(query)) continue
    }
    matches.push({ row, titleHit })
  }

  matches.sort((a, b) => {
    if (a.titleHit !== b.titleHit) return a.titleHit ? -1 : 1
    return createdTime(b.row) - createdTime(a.row)
  })

  const result: Record<string, unknown> = {
    total_matches: matches.length,
    returned: Math.min(matches.length, limit),
    items: matches.slice(0, limit).map((m) => summarizeRow(m.row)),
  }
  if (input.industry && matches.length === 0) {
    result.industry_suggestions = closestIndustries(input.industry, rows)
  }
  return result
}

type DetailEntry = { id: string; found: false } | Record<string, unknown>

async function loadDetail(rawId: string): Promise<DetailEntry> {
  const check = checkUseCaseId(rawId)
  if (check.kind === "invalid") return { id: rawId, found: false }
  const id = check.id
  const view = await getCachedUseCaseView(id)
  if (!view) return { id, found: false }
  const { row, related } = view
  const entry = (key: string) =>
    (row.fieldEntries ?? []).find((e) => e.key.toLowerCase() === key)?.value.trim() || null
  const content = entry("content")
  const truncated = content !== null && content.length > MAX_CONTENT_CHARS
  const contentOut =
    content === null
      ? null
      : truncated
        ? `${content.slice(0, MAX_CONTENT_CHARS)}\n\n[Truncated. Full text: ${atlasUrl(id)}]`
        : content
  return {
    ...summarizeRow(row),
    found: true,
    type: entry("type"),
    content: contentOut,
    content_truncated: truncated,
    related: related.slice(0, MAX_RELATED).map((r) => ({
      id: r.id,
      title: r.title ?? null,
      atlas_url: atlasUrl(r.id),
    })),
  }
}

function textResult(payload: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  }
}

export function registerAtlasTools(server: McpServer) {
  server.registerTool(
    "search_use_cases",
    {
      title: "Search AI use cases",
      description:
        "Search AI Atlas, a database of human-reviewed, published real-world AI implementation cases (companies deploying AI) from https://ai-atlas.app. " +
        "Use this first to find cases by keyword, industry, country, or date added. " +
        "Each result has a summary, the original source_url and an atlas_url on ai-atlas.app; cite them. " +
        "Results omit the full write-up: call get_use_case_detail with an id for the full text. " +
        "If an industry filter matches nothing, the response lists the closest real industry names to retry with.",
      inputSchema: searchInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => {
      try {
        return textResult(await runSearch(input))
      } catch (error) {
        console.error("[mcp]", "search_use_cases failed", error)
        return textResult({ error: "Search is temporarily unavailable." }, true)
      }
    },
  )

  server.registerTool(
    "get_use_case_detail",
    {
      title: "Get AI use case detail",
      description:
        "Read the full write-up of one to three published AI Atlas use cases by id (ids come from search_use_cases). " +
        "Returns the case type, full content (long text is truncated with a pointer to the full page), source_url, atlas_url and up to 6 related cases. " +
        "Pass up to three ids to compare cases side by side. " +
        "An id that does not exist or is not publicly available returns found: false.",
      inputSchema: detailInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ ids }) => {
      try {
        const items = await Promise.all(ids.map((id) => loadDetail(id)))
        return textResult({ items })
      } catch (error) {
        console.error("[mcp]", "get_use_case_detail failed", error)
        return textResult({ error: "Use case detail is temporarily unavailable." }, true)
      }
    },
  )
}
