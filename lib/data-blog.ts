import { unstable_cache } from "next/cache"
import { cache } from "react"
import type { SupabaseClient } from "@supabase/supabase-js"
import { CACHE_TAGS, DETAIL_REVALIDATE_SECONDS } from "@/lib/cache-tags"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { normalizeWeeklyReportContent } from "@/lib/normalize-weekly-report-content"
import type {
  AdminBlogPost,
  BlogArticleContent,
  BlogPost,
  BlogPostKind,
  BlogPostListItem,
  BlogPostRelatedItem,
} from "@/lib/types-blog"

export { normalizeWeeklyReportContent } from "@/lib/normalize-weekly-report-content"

const TABLE = "AI_Atlas_Blog_Posts" as const

type BlogRow = {
  id: string
  post_kind: string
  slug: string
  week_start: string | null
  week_end: string | null
  title: string
  summary: string | null
  tags: string[] | null
  related_case_ids: string[] | null
  new_use_cases_count: number | null
  new_companies_count: number | null
  countries_count: number | null
  industries_count: number | null
  content: unknown
  published_at: string
}

const LIST_SELECT =
  "id, post_kind, slug, week_start, week_end, title, summary, tags, new_use_cases_count, published_at" as const

const RELATED_SELECT = `${LIST_SELECT}, related_case_ids` as const

function asKind(v: string): BlogPostKind {
  return v === "article" ? "article" : "weekly_report"
}

function mapListRow(row: BlogRow): BlogPostListItem {
  return {
    id: row.id,
    postKind: asKind(row.post_kind),
    slug: row.slug,
    weekStart: row.week_start,
    weekEnd: row.week_end,
    title: row.title,
    summary: row.summary ?? "",
    tags: row.tags ?? [],
    newUseCasesCount: row.new_use_cases_count ?? 0,
    publishedAt: row.published_at,
  }
}

function mapRelatedRow(row: BlogRow): BlogPostRelatedItem {
  return {
    ...mapListRow(row),
    relatedCaseIds: (row.related_case_ids ?? []).map(String),
  }
}

function weeklySlugToWeekStart(slug: string): string | null {
  const m = /^weekly-(\d{4}-\d{2}-\d{2})$/.exec(slug)
  return m ? m[1] : null
}

/**
 * When Supabase has no row for `weekly-YYYY-MM-DD`, serve an in-memory stub -
 * in `next dev` only, so a local or mis-synced env never yields a blind 404.
 * Keyed to NODE_ENV rather than VERCEL because `vercel env pull` sets VERCEL=1
 * locally. `BLOG_DISABLE_WEEKLY_STUB=true` turns it off in dev too.
 *
 * It used to be on everywhere unless disabled, and production never disabled
 * it: every nonexistent weekly-YYYY-MM-DD slug returned 200 with a fabricated
 * report telling the reader to "save a weekly post to Supabase", each such
 * slug a fresh ISR write; and a failed list read showed one fake post instead
 * of an empty list, masking the failure.
 */
function allowStubWeeklyWhenMissing(): boolean {
  if (process.env.NODE_ENV === "production") return false
  const off = process.env.BLOG_DISABLE_WEEKLY_STUB
  return off !== "1" && off !== "true"
}

function normalizeBlogSlugParam(raw: string): string {
  let s = raw.trim()
  while (s.endsWith("/")) s = s.slice(0, -1)
  try {
    s = decodeURIComponent(s)
  } catch {
    /* keep s */
  }
  return s
}

function weekRangeFromStart(weekStart: string): { weekStart: string; weekEnd: string } {
  const start = new Date(`${weekStart}T12:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const weekEnd = end.toISOString().slice(0, 10)
  return { weekStart, weekEnd }
}

function buildStubWeeklyBlogPost(slug: string): BlogPost | null {
  const ws = weeklySlugToWeekStart(slug)
  if (!ws) return null
  const { weekStart, weekEnd } = weekRangeFromStart(ws)
  const publishedAt = `${weekStart}T12:00:00.000Z`
  return {
    id: `local-stub:${slug}`,
    postKind: "weekly_report",
    slug,
    weekStart,
    weekEnd,
    title: `AI Atlas Weekly Report — Week of ${weekStart}`,
    summary:
      "This week is not in the database yet. Generate and save a weekly post to Supabase, or open an existing slug from /blog.",
    tags: ["Weekly", "Preview"],
    newUseCasesCount: 0,
    publishedAt,
    content: normalizeWeeklyReportContent({}),
    relatedCaseIds: [],
    newCompaniesCount: 0,
    countriesCount: 0,
    industriesCount: 0,
  }
}

function blogPostToListItem(p: BlogPost): BlogPostListItem {
  return {
    id: p.id,
    postKind: p.postKind,
    slug: p.slug,
    weekStart: p.weekStart,
    weekEnd: p.weekEnd,
    title: p.title,
    summary: p.summary,
    tags: p.tags,
    newUseCasesCount: p.newUseCasesCount,
    publishedAt: p.publishedAt,
  }
}

function parseArticleContent(raw: unknown): BlogArticleContent {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return {
    markdown: typeof o.markdown === "string" ? o.markdown : undefined,
    body: typeof o.body === "string" ? o.body : undefined,
  }
}

function mapFullRow(row: BlogRow): BlogPost {
  const kind = asKind(row.post_kind)
  const content =
    kind === "weekly_report" ? normalizeWeeklyReportContent(row.content) : parseArticleContent(row.content)

  return {
    ...mapListRow(row),
    content,
    relatedCaseIds: (row.related_case_ids ?? []).map(String),
    newCompaniesCount: row.new_companies_count ?? 0,
    countriesCount: row.countries_count ?? 0,
    industriesCount: row.industries_count ?? 0,
  }
}

/**
 * The two list reads, given a client, so the cached path can hand them a
 * service-role one.
 *
 * That separation is the whole point. unstable_cache runs outside the request
 * scope, where the cookie-scoped client from supabase/server throws on
 * cookies(). Wrapping getBlogPosts directly once emptied the sitemap's blog
 * section from 25 URLs to 2: the throw was swallowed by the catch below, the
 * stub fallback left a single post, and the route still returned 200 and valid
 * XML. So the cached path never constructs a cookie client, and where no
 * service-role key exists the read simply goes uncached rather than into the
 * cache scope.
 *
 * The service role also sees hidden posts, so every public read here filters on
 * is_visible, the same condition the anon policy enforces.
 */
async function fetchBlogListItems(
  supabase: SupabaseClient,
): Promise<BlogPostListItem[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select(LIST_SELECT)
    .eq("is_visible", true)
    .order("published_at", { ascending: false })

  if (error) throw new Error(`[blog] getBlogPosts: ${error.message}`)
  return (data as BlogRow[] | null)?.map(mapListRow) ?? []
}

const getCachedBlogListItems = unstable_cache(
  async () => {
    const supabase = createServiceRoleClient()
    if (!supabase) throw new Error("service role client unavailable")
    return fetchBlogListItems(supabase)
  },
  ["blog-posts-v2"],
  { revalidate: DETAIL_REVALIDATE_SECONDS, tags: [CACHE_TAGS.blog] },
)

export async function getBlogPosts(): Promise<BlogPostListItem[]> {
  const remote = createServiceRoleClient()
    ? await getCachedBlogListItems()
    : await fetchBlogListItems(await createClient())

  if (remote.length === 0 && allowStubWeeklyWhenMissing()) {
    const stub = buildStubWeeklyBlogPost("weekly-2026-04-04")
    if (stub) return [blogPostToListItem(stub)]
  }

  return remote
}

/** See fetchBlogListItems for why this takes a client rather than making one. */
async function fetchBlogRelatedItems(
  supabase: SupabaseClient,
): Promise<BlogPostRelatedItem[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select(RELATED_SELECT)
    .eq("is_visible", true)
    .order("published_at", { ascending: false })

  if (error) throw new Error(`[blog] getBlogPostsWithRelatedCaseIds: ${error.message}`)
  return (data as BlogRow[] | null)?.map(mapRelatedRow) ?? []
}

const getCachedBlogRelatedItems = unstable_cache(
  async () => {
    const supabase = createServiceRoleClient()
    if (!supabase) throw new Error("service role client unavailable")
    return fetchBlogRelatedItems(supabase)
  },
  ["blog-posts-related-v2"],
  { revalidate: DETAIL_REVALIDATE_SECONDS, tags: [CACHE_TAGS.blog] },
)

export async function getBlogPostsWithRelatedCaseIds(): Promise<BlogPostRelatedItem[]> {
  return createServiceRoleClient()
    ? getCachedBlogRelatedItems()
    : fetchBlogRelatedItems(await createClient())
}

async function fetchBlogRowBySlug(supabase: SupabaseClient, slugNorm: string): Promise<BlogRow | null> {
  const { data, error } = await supabase.from(TABLE).select("*").eq("slug", slugNorm).eq("is_visible", true).maybeSingle()
  if (error) throw new Error(`[blog] getBlogPostBySlug: ${error.message}`)
  return (data as BlogRow | null) ?? null
}

/** Tagged so the blog purge reaches the cached post page, not only the lists. */
const getCachedBlogRowBySlug = unstable_cache(
  async (slugNorm: string) => {
    const supabase = createServiceRoleClient()
    if (!supabase) throw new Error("service role client unavailable")
    return fetchBlogRowBySlug(supabase, slugNorm)
  },
  ["blog-post-by-slug-v2"],
  { revalidate: DETAIL_REVALIDATE_SECONDS, tags: [CACHE_TAGS.blog] },
)

async function loadBlogPostBySlug(slug: string): Promise<BlogPost | null> {
  const slugNorm = normalizeBlogSlugParam(slug)
  const row = createServiceRoleClient()
    ? await getCachedBlogRowBySlug(slugNorm)
    : await fetchBlogRowBySlug(await createClient(), slugNorm)
  let post: BlogPost | null = row ? mapFullRow(row) : null

  if (!post && allowStubWeeklyWhenMissing()) {
    post = buildStubWeeklyBlogPost(slugNorm)
  }
  return post
}

/** generateMetadata and the page both read the post in one request; cache() makes that one query, not two full-content selects. */
export const getBlogPostBySlug = cache(loadBlogPostBySlug)

export async function getAdjacentBlogPosts(post: BlogPost): Promise<{
  prev: BlogPostListItem | null
  next: BlogPostListItem | null
}> {
  const supabase = createServiceRoleClient() ?? (await createClient())

  if (post.postKind === "weekly_report" && post.weekStart) {
    if (post.id.startsWith("local-stub:")) {
      return { prev: null, next: null }
    }

    const [{ data: prevRow }, { data: nextRow }] = await Promise.all([
      supabase
        .from(TABLE)
        .select(LIST_SELECT)
        .eq("is_visible", true)
        .eq("post_kind", "weekly_report")
        .lt("week_start", post.weekStart)
        .order("week_start", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from(TABLE)
        .select(LIST_SELECT)
        .eq("is_visible", true)
        .eq("post_kind", "weekly_report")
        .gt("week_start", post.weekStart)
        .order("week_start", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ])

    return {
      prev: prevRow ? mapListRow(prevRow as BlogRow) : null,
      next: nextRow ? mapListRow(nextRow as BlogRow) : null,
    }
  }

  const [{ data: prevArticle }, { data: nextArticle }] = await Promise.all([
    supabase
      .from(TABLE)
      .select(LIST_SELECT)
      .eq("is_visible", true)
      .eq("post_kind", "article")
      .lt("published_at", post.publishedAt)
      .order("published_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from(TABLE)
      .select(LIST_SELECT)
      .eq("is_visible", true)
      .eq("post_kind", "article")
      .gt("published_at", post.publishedAt)
      .order("published_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ])

  return {
    prev: prevArticle ? mapListRow(prevArticle as BlogRow) : null,
    next: nextArticle ? mapListRow(nextArticle as BlogRow) : null,
  }
}

/** Minimal fields for the per-post OG image. Deliberately not
  * getBlogPostBySlug: that selects "*", pulling the whole content column for a
  * card that only needs a title and a date. */
export async function getBlogPostOgSummary(slug: string): Promise<{
  title: string
  postKind: BlogPostKind
  weekStart: string | null
  weekEnd: string | null
  publishedAt: string | null
} | null> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from(TABLE)
      .select("post_kind, title, week_start, week_end, published_at")
      .eq("slug", normalizeBlogSlugParam(slug))
      .eq("is_visible", true)
      .maybeSingle()

    if (error || !data) return null
    const row = data as {
      post_kind: string
      title: string | null
      week_start: string | null
      week_end: string | null
      published_at: string | null
    }
    return {
      title: (row.title ?? "").trim(),
      postKind: asKind(row.post_kind),
      weekStart: row.week_start,
      weekEnd: row.week_end,
      publishedAt: row.published_at,
    }
  } catch (e) {
    console.error("[blog] getBlogPostOgSummary", e)
    return null
  }
}

/** Every post, hidden ones included (admin only). */
export async function getAdminBlogPosts(): Promise<AdminBlogPost[]> {
  const supabase = createServiceRoleClient()
  if (!supabase) throw new Error("[blog] getAdminBlogPosts: service role client unavailable")
  const { data, error } = await supabase
    .from(TABLE)
    .select("id, post_kind, slug, title, published_at, is_visible")
    .order("published_at", { ascending: false })

  if (error) throw new Error(`[blog] getAdminBlogPosts: ${error.message}`)
  return data.map((row) => ({
    id: row.id,
    postKind: asKind(row.post_kind),
    slug: row.slug,
    title: row.title,
    publishedAt: row.published_at,
    isVisible: row.is_visible,
  }))
}

/** One post whether visible or hidden, read fresh for the admin preview. */
export async function getAdminBlogPostBySlug(slug: string): Promise<BlogPost | null> {
  const supabase = createServiceRoleClient()
  if (!supabase) throw new Error("[blog] getAdminBlogPostBySlug: service role client unavailable")
  const { data, error } = await supabase.from(TABLE).select("*").eq("slug", normalizeBlogSlugParam(slug)).maybeSingle()
  if (error) throw new Error(`[blog] getAdminBlogPostBySlug: ${error.message}`)
  return data ? mapFullRow(data as BlogRow) : null
}

/** Show or hide one post on the public site (admin only). */
export async function updateBlogVisibility(
  id: string,
  isVisible: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  if (!supabase) return { ok: false, error: "Service role not available" }
  const { data, error } = await supabase.from(TABLE).update({ is_visible: isVisible }).eq("id", id).select("id")
  if (error) {
    console.error("[blog] updateBlogVisibility", error.message)
    return { ok: false, error: error.message }
  }
  return data.length === 1 ? { ok: true } : { ok: false, error: "Post not found" }
}
