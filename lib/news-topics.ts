import type { NewsItem } from "@/lib/types-news"

export const NEWS_TOPICS = [
  { value: "models", label: "Models & products", short: "Models" },
  { value: "agents", label: "Building with agents", short: "Agents" },
  { value: "research", label: "Research & science", short: "Research" },
  { value: "enterprise", label: "Enterprise & adoption", short: "Enterprise" },
  { value: "safety", label: "Safety, security & policy", short: "Safety & policy" },
  { value: "work", label: "Work & careers", short: "Work" },
] as const

export type NewsTopic = (typeof NEWS_TOPICS)[number]["value"]

const TOPIC_LABELS = new Map<string, string>(NEWS_TOPICS.map((topic) => [topic.value, topic.label]))

export function isNewsTopic(value: unknown): value is NewsTopic {
  return typeof value === "string" && TOPIC_LABELS.has(value)
}

export function newsTopicLabel(topic: NewsTopic): string {
  return TOPIC_LABELS.get(topic) ?? topic
}

export const NEWS_FORMATS = [
  { value: "article", label: "Articles" },
  { value: "builder", label: "Builder posts" },
  { value: "podcast", label: "Podcasts" },
] as const

export type NewsFormat = (typeof NEWS_FORMATS)[number]["value"]

export function isNewsFormat(value: unknown): value is NewsFormat {
  return NEWS_FORMATS.some((format) => format.value === value)
}

function isXPost(url: string | null): boolean {
  if (!url) return false
  try {
    const host = new URL(url).hostname.replace(/^www\./, "")
    return host === "x.com" || host === "twitter.com"
  } catch {
    return false
  }
}

/** Derived from what the news pipeline already writes: its podcast and builders tags, and links to X posts. */
export function newsFormat(item: NewsItem): NewsFormat {
  const tags = item.tags.map((tag) => tag.toLowerCase())
  if (tags.includes("podcast")) return "podcast"
  if (tags.includes("builders") || isXPost(item.url)) return "builder"
  return "article"
}
