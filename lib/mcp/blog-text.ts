import type { BlogArticleContent, BlogPost } from "@/lib/types-blog"
import type { WeeklyReportContent } from "@/lib/types-weekly-report"

const SITE_ORIGIN = "https://ai-atlas.app"
const MAX_LINKS = 50

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 6) return
  if (typeof value === "string") {
    const text = value.trim()
    if (text) out.push(text)
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1)
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out, depth + 1)
  }
}

function weeklyToMarkdown(content: WeeklyReportContent): string {
  const parts: string[] = []
  const overview = content.overview
  parts.push(
    `New use cases: ${overview.newUseCases}. New companies: ${overview.newCompanies}. Countries: ${overview.countriesCount}. Industries: ${overview.industriesCount}.`,
  )

  if (content.highlights.length > 0) {
    parts.push("## Highlights")
    for (const h of content.highlights) {
      const title = clean(h.title)
      const heading = h.use_case_id && title ? `[${title}](${SITE_ORIGIN}/use-cases/${h.use_case_id})` : title
      const meta = [h.company, h.country, h.industry].map(clean).filter(Boolean).join(" | ")
      parts.push([`### ${heading}`, meta, clean(h.description)].filter(Boolean).join("\n\n"))
    }
  }

  if (content.trends.length > 0) {
    parts.push("## Trends")
    for (const t of content.trends) {
      parts.push([`### ${clean(t.title)}`, clean(t.description)].filter(Boolean).join("\n\n"))
    }
  }

  return parts.join("\n\n")
}

function articleToMarkdown(raw: BlogArticleContent): string {
  const direct = clean(raw.markdown) || clean(raw.body)
  if (direct) return direct
  const strings: string[] = []
  collectStrings(raw, strings)
  return strings.join("\n\n")
}

export function blogPostToMarkdown(post: BlogPost): string {
  if (post.postKind === "weekly_report") return weeklyToMarkdown(post.content as WeeklyReportContent)
  return articleToMarkdown(post.content as BlogArticleContent)
}

export function extractLinks(markdown: string): string[] {
  const seen = new Set<string>()
  for (const match of markdown.matchAll(/https?:\/\/[^\s<>()[\]"'`]+/g)) {
    const url = match[0].replace(/[.,;:!?*_]+$/, "")
    if (url) seen.add(url)
    if (seen.size >= MAX_LINKS) break
  }
  return [...seen]
}
