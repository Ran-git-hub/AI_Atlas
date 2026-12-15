import { z } from "zod"
import type { McpServer } from "@modelcontextprotocol/server"
import { getCachedUseCaseView, getCachedUseCasesCatalogRows } from "@/lib/data"
import { getCachedNewsItems } from "@/lib/data-news"
import { getBlogPostBySlug, getBlogPosts } from "@/lib/data-blog"
import { buildIndustryDetail, getCachedIndustrySummaries } from "@/lib/data-industries"
import { getCachedCountrySummaries } from "@/lib/data-countries"
import { blogPostToMarkdown, extractLinks } from "@/lib/mcp/blog-text"
import { checkUseCaseId } from "@/lib/use-case-id"
import { recordOutcome } from "@/lib/mcp/log"
import type { UseCaseCatalogRow } from "@/lib/types"
import type { NewsItem } from "@/lib/types-news"
import type { BlogPostListItem } from "@/lib/types-blog"

const SITE_ORIGIN = "https://ai-atlas.app"
const DEFAULT_LIMIT = 10
const MAX_LIMIT = 20
const MAX_QUERY_LENGTH = 200
const MAX_CONTENT_CHARS = 8000
const MAX_RELATED = 6
const MAX_INDUSTRY_HINTS = 5
const DEFAULT_STATS_LIMIT = 20
const MAX_STATS_LIMIT = 80
const MAX_BLOG_CHARS = 24000
const MAX_OTHER_MATCHES = 5
const DRILL_DOWN_CASES = 8

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

function isCalendarDate(value: string): boolean {
  const t = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value
}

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
    .refine(isCalendarDate, "Not a valid date")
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

const sinceField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isCalendarDate, "Not a valid date")
  .optional()

const limitField = (fallback: number, max: number) =>
  z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(`Number of results to return. Default ${fallback}, values above ${max} are reduced to ${max}.`)

const statsInput = z.object({
  group_by: z
    .enum(["industry", "country"])
    .optional()
    .describe("Group the overview by 'industry' (default) or 'country'. Ignored when industry is given."),
  industry: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Industry name, case-insensitive substring match. When given, returns a drill-down for that one industry instead of the overview."),
  limit: limitField(DEFAULT_STATS_LIMIT, MAX_STATS_LIMIT),
})

const signalsInput = z.object({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Keywords matched case-insensitively against title, summary, ai_atlas_take, tags and source name. Max 200 characters."),
  tag: z.string().max(MAX_QUERY_LENGTH).optional().describe("Exact tag (case-insensitive)."),
  source: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Publisher name, case-insensitive substring match against source_name."),
  since: sinceField.describe("Only items published on or after this date (YYYY-MM-DD)."),
  limit: limitField(DEFAULT_LIMIT, MAX_LIMIT),
})

const blogSearchInput = z.object({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe("Keywords matched case-insensitively against title, summary and tags. Max 200 characters."),
  tag: z.string().max(MAX_QUERY_LENGTH).optional().describe("Exact tag (case-insensitive)."),
  kind: z
    .enum(["weekly_report", "article"])
    .optional()
    .describe("'weekly_report' for the weekly roundups, 'article' for feature articles."),
  limit: limitField(DEFAULT_LIMIT, MAX_LIMIT),
})

const blogPostInput = z.object({
  slug: z.string().min(1).max(MAX_QUERY_LENGTH).describe("Post slug taken from search_blog results."),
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

function sharedPrefix(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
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
      else if (nameTokens.some((nt) => nt.includes(t) || t.includes(nt) || sharedPrefix(nt, t) >= 4)) score += 1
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
  if (input.industry && matches.length === 0 && !rows.some((r) => norm(r.industry).includes(industry))) {
    result.industry_suggestions = closestIndustries(input.industry, rows)
  }
  return result
}

type DetailEntry = { id: string; found: false } | Record<string, unknown>

async function loadDetail(rawId: string): Promise<DetailEntry> {
  const check = checkUseCaseId(rawId)
  if (check.kind === "invalid") return { id: rawId, found: false }
  const id = check.id
  const rows = await getCachedUseCasesCatalogRows()
  if (!rows.some((r) => r.id === id)) return { id, found: false }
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

function resolveCount(limit: number | undefined, fallback: number, max: number): number {
  return Math.min(limit ?? fallback, max)
}

function companyKey(row: UseCaseCatalogRow): string {
  return (row.company_name ?? "").trim() || (row.company_id ?? "").trim()
}

function mapCounts(items: { name: string; count: number }[]) {
  return items.map((i) => ({ name: i.name, count: i.count }))
}

async function runStats(input: z.infer<typeof statsInput>) {
  const rows = await getCachedUseCasesCatalogRows()
  const limit = resolveCount(input.limit, DEFAULT_STATS_LIMIT, MAX_STATS_LIMIT)
  const totals = {
    total_published_use_cases: rows.length,
    total_companies: new Set(rows.map(companyKey).filter(Boolean)).size,
  }

  if (input.industry && norm(input.industry)) {
    const wanted = norm(input.industry)
    const summaries = await getCachedIndustrySummaries()
    const matches = summaries.filter((s) => norm(s.name).includes(wanted))
    const picked = matches.find((s) => norm(s.name) === wanted) ?? matches[0]
    const detail = picked ? buildIndustryDetail(rows, picked.slug) : null
    if (!picked || !detail) {
      return { ...totals, found: false, closest_industries: closestIndustries(input.industry, rows) }
    }
    return {
      ...totals,
      found: true,
      industry: detail.name,
      atlas_url: `${SITE_ORIGIN}/industries/${detail.slug}`,
      use_case_count: detail.useCaseCount,
      company_count: detail.companyCount,
      country_count: detail.countryCount,
      top_countries: mapCounts(detail.relatedCountries),
      top_companies: mapCounts(detail.topCompanies),
      recent_cases: detail.recentUseCases.slice(0, DRILL_DOWN_CASES).map((r) => ({
        id: r.id,
        title: r.title ?? null,
        atlas_url: atlasUrl(r.id),
      })),
      other_matching_industries: matches
        .filter((s) => s !== picked)
        .slice(0, MAX_OTHER_MATCHES)
        .map((s) => s.name),
    }
  }

  if (input.group_by === "country") {
    const summaries = await getCachedCountrySummaries()
    return {
      ...totals,
      group_by: "country",
      total_groups: summaries.length,
      returned: Math.min(summaries.length, limit),
      items: summaries.slice(0, limit).map((s) => ({
        name: s.name,
        use_case_count: s.useCaseCount,
        company_count: s.companyCount,
        top_industries: mapCounts(s.topIndustries),
        atlas_url: `${SITE_ORIGIN}/countries/${s.slug}`,
      })),
    }
  }

  const summaries = await getCachedIndustrySummaries()
  return {
    ...totals,
    group_by: "industry",
    total_groups: summaries.length,
    returned: Math.min(summaries.length, limit),
    items: summaries.slice(0, limit).map((s) => ({
      name: s.name,
      use_case_count: s.useCaseCount,
      company_count: s.companyCount,
      top_countries: mapCounts(s.topCountries),
      atlas_url: `${SITE_ORIGIN}/industries/${s.slug}`,
    })),
  }
}

function publishedDate(item: NewsItem): string {
  return (item.publishedAt ?? "").slice(0, 10)
}

function publishedTime(item: NewsItem): number {
  const t = Date.parse(item.publishedAt ?? "")
  return Number.isNaN(t) ? 0 : t
}

function summarizeSignal(item: NewsItem) {
  return {
    title: item.title,
    summary: item.summary,
    ai_atlas_take: item.aiAtlasTake,
    source_name: item.sourceName,
    published_at: item.publishedAt,
    tags: item.tags,
    source_url: item.url,
    atlas_url: `${SITE_ORIGIN}/news`,
  }
}

async function runSignals(input: z.infer<typeof signalsInput>) {
  const items = await getCachedNewsItems()
  const query = norm(input.query)
  const tag = norm(input.tag)
  const source = norm(input.source)
  const limit = resolveCount(input.limit, DEFAULT_LIMIT, MAX_LIMIT)

  const matches = items.filter((item) => {
    if (input.since && publishedDate(item) < input.since) return false
    if (tag && !item.tags.some((t) => norm(t) === tag)) return false
    if (source && !norm(item.sourceName).includes(source)) return false
    if (query) {
      const haystack = [item.title, item.summary, item.aiAtlasTake, item.tags.join(" "), item.sourceName]
        .map(norm)
        .join("\n")
      if (!haystack.includes(query)) return false
    }
    return true
  })
  matches.sort((a, b) => publishedTime(b) - publishedTime(a))

  const dated = items.filter((i) => i.publishedAt).sort((a, b) => publishedTime(a) - publishedTime(b))
  return {
    total_matches: matches.length,
    returned: Math.min(matches.length, limit),
    coverage: {
      note: "Only the most recent published signals are searchable; older items are not available through this tool.",
      items_in_window: items.length,
      oldest_published_at: dated[0]?.publishedAt ?? null,
      newest_published_at: dated[dated.length - 1]?.publishedAt ?? null,
    },
    items: matches.slice(0, limit).map(summarizeSignal),
  }
}

const blogUrl = (slug: string) => `${SITE_ORIGIN}/blog/${slug}`

function normalizeSlug(raw: string): string {
  let s = raw.trim()
  while (s.endsWith("/")) s = s.slice(0, -1)
  try {
    s = decodeURIComponent(s)
  } catch {
    return s
  }
  return s
}

function summarizePost(post: BlogPostListItem) {
  return {
    slug: post.slug,
    title: post.title,
    summary: post.summary,
    tags: post.tags,
    kind: post.postKind,
    published_at: post.publishedAt,
    atlas_url: blogUrl(post.slug),
  }
}

async function listPublicPosts(): Promise<BlogPostListItem[]> {
  const posts = await getBlogPosts()
  return posts.filter((p) => !p.id.startsWith("local-stub:"))
}

async function runBlogSearch(input: z.infer<typeof blogSearchInput>) {
  const posts = await listPublicPosts()
  const query = norm(input.query)
  const tag = norm(input.tag)
  const limit = resolveCount(input.limit, DEFAULT_LIMIT, MAX_LIMIT)

  const matches = posts.filter((p) => {
    if (input.kind && p.postKind !== input.kind) return false
    if (tag && !p.tags.some((t) => norm(t) === tag)) return false
    if (query && ![p.title, p.summary, p.tags.join(" ")].map(norm).join("\n").includes(query)) return false
    return true
  })

  return {
    total_matches: matches.length,
    returned: Math.min(matches.length, limit),
    items: matches.slice(0, limit).map(summarizePost),
  }
}

async function runBlogPost(rawSlug: string) {
  const slug = normalizeSlug(rawSlug)
  const posts = await listPublicPosts()
  if (!posts.some((p) => p.slug === slug)) return { found: false, slug: rawSlug }

  const post = await getBlogPostBySlug(slug)
  if (!post || post.id.startsWith("local-stub:")) return { found: false, slug: rawSlug }

  const markdown = blogPostToMarkdown(post)
  const truncated = markdown.length > MAX_BLOG_CHARS
  return {
    found: true,
    ...summarizePost(post),
    content: truncated
      ? `${markdown.slice(0, MAX_BLOG_CHARS)}\n\n[Truncated. Full text: ${blogUrl(post.slug)}]`
      : markdown,
    content_truncated: truncated,
    links: extractLinks(markdown),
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
        const result = await runSearch(input)
        recordOutcome("search_use_cases", result.returned as number)
        return textResult(result)
      } catch (error) {
        console.error("[mcp]", "search_use_cases failed", error)
        recordOutcome("search_use_cases", null, "error")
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
        const found = items.filter((i) => i.found === true).length
        recordOutcome("get_use_case_detail", found, found === 0 ? "not_found" : "ok")
        return textResult({ items })
      } catch (error) {
        console.error("[mcp]", "get_use_case_detail failed", error)
        recordOutcome("get_use_case_detail", null, "error")
        return textResult({ error: "Use case detail is temporarily unavailable." }, true)
      }
    },
  )

  server.registerTool(
    "get_atlas_stats",
    {
      title: "AI Atlas statistics",
      description:
        "Get the shape of AI Atlas, a database of human-reviewed, published real-world AI implementation cases from https://ai-atlas.app. " +
        "Without industry: totals (published use cases, companies) plus every industry (group_by 'industry', default) or country (group_by 'country') with use case count, company count, top countries or industries and an atlas_url. " +
        "With industry: a drill-down for one industry (case-insensitive substring) with top countries, top companies and up to 8 recent cases. " +
        "Use it for overviews and to find the exact industry or country names to pass to search_use_cases. " +
        "If the industry matches nothing, found is false and the closest real industry names are listed.",
      inputSchema: statsInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => {
      try {
        const result: Record<string, unknown> = await runStats(input)
        if (result.found === false) recordOutcome("get_atlas_stats", 0, "not_found")
        else recordOutcome("get_atlas_stats", result.found === true ? 1 : (result.returned as number))
        return textResult(result)
      } catch (error) {
        console.error("[mcp]", "get_atlas_stats failed", error)
        recordOutcome("get_atlas_stats", null, "error")
        return textResult({ error: "Statistics are temporarily unavailable." }, true)
      }
    },
  )

  server.registerTool(
    "search_signals",
    {
      title: "Search AI news signals",
      description:
        "Search the AI Atlas Signals feed: published AI news items, each with a summary, an AI Atlas take, the publisher and the original source_url. " +
        "Filter by keyword, exact tag, publisher or date. Newest first. " +
        "Only the most recent items are searchable: the response includes a coverage object with the oldest and newest published_at so you know the date window. " +
        "For implementation cases use search_use_cases; for longer analysis use search_blog.",
      inputSchema: signalsInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => {
      try {
        const result = await runSignals(input)
        recordOutcome("search_signals", result.returned)
        return textResult(result)
      } catch (error) {
        console.error("[mcp]", "search_signals failed", error)
        recordOutcome("search_signals", null, "error")
        return textResult({ error: "Signals are temporarily unavailable." }, true)
      }
    },
  )

  server.registerTool(
    "search_blog",
    {
      title: "Search AI Atlas blog",
      description:
        "Search AI Atlas blog posts: weekly reports (new cases and trends of the week) and feature articles. " +
        "Filter by keyword, exact tag or kind ('weekly_report' or 'article'). Returns slug, title, summary, tags, kind, published_at and atlas_url. " +
        "Call get_blog_post with a slug to read the full text.",
      inputSchema: blogSearchInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => {
      try {
        const result = await runBlogSearch(input)
        recordOutcome("search_blog", result.returned)
        return textResult(result)
      } catch (error) {
        console.error("[mcp]", "search_blog failed", error)
        recordOutcome("search_blog", null, "error")
        return textResult({ error: "Blog search is temporarily unavailable." }, true)
      }
    },
  )

  server.registerTool(
    "get_blog_post",
    {
      title: "Get AI Atlas blog post",
      description:
        "Read one AI Atlas blog post by slug (slugs come from search_blog) as Markdown, with the list of links it cites. " +
        "Very long text is truncated with a pointer to the full page. " +
        "A slug that does not exist returns found: false.",
      inputSchema: blogPostInput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ slug }) => {
      try {
        const result = await runBlogPost(slug)
        if (result.found) recordOutcome("get_blog_post", 1)
        else recordOutcome("get_blog_post", 0, "not_found")
        return textResult(result)
      } catch (error) {
        console.error("[mcp]", "get_blog_post failed", error)
        recordOutcome("get_blog_post", null, "error")
        return textResult({ error: "Blog post is temporarily unavailable." }, true)
      }
    },
  )
}
