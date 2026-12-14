"use client"

import { Search, X } from "lucide-react"
import { useMemo, useState } from "react"
import type { BlogPostListItem } from "@/lib/types-blog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { BlogPostListCard } from "@/components/blog/blog-post-list-card"

function matchesQuery(post: BlogPostListItem, query: string): boolean {
  if (!query) return true
  const haystack = `${post.title} ${post.summary} ${post.tags.join(" ")}`.toLowerCase()
  return haystack.includes(query)
}

function tagOptions(posts: BlogPostListItem[]): string[] {
  const tags = new Map<string, string>()
  for (const post of posts) {
    for (const tag of post.tags) {
      const key = tag.toLowerCase()
      if (!tags.has(key)) tags.set(key, tag)
    }
  }
  return Array.from(tags.values()).sort((a, b) => a.localeCompare(b))
}

export function BlogPostList({ posts }: { posts: BlogPostListItem[] }) {
  const [query, setQuery] = useState("")
  const [tag, setTag] = useState("all")

  const tags = useMemo(() => tagOptions(posts), [posts])
  const queryNorm = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      posts
        .filter((post) => tag === "all" || post.tags.some((postTag) => postTag.toLowerCase() === tag))
        .filter((post) => matchesQuery(post, queryNorm)),
    [posts, queryNorm, tag],
  )
  const hasFilters = queryNorm !== "" || tag !== "all"

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search title, summary, or tag"
            className="border-slate-800 bg-[#1a1a1a] pl-11 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:border-cyan-500/60 focus-visible:ring-cyan-500/20"
          />
        </div>

        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <Select value={tag} onValueChange={setTag}>
            <SelectTrigger className="w-full border-slate-800 bg-[#1a1a1a] text-slate-100 focus:ring-cyan-500/20 sm:w-[180px]">
              <SelectValue placeholder="Tag" />
            </SelectTrigger>
            <SelectContent className="border-slate-800 bg-slate-950 text-slate-100">
              <SelectItem value="all">All tags</SelectItem>
              {tags.map((name) => (
                <SelectItem key={name} value={name.toLowerCase()}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setQuery("")
                setTag("all")
              }}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-slate-800 bg-[#1a1a1a] px-3 text-sm font-medium text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-300"
            >
              <X className="h-4 w-4" />
              Reset
            </button>
          ) : null}
        </div>
      </div>

      {hasFilters ? (
        <p className="text-xs text-slate-400">
          Showing {filtered.length} / {posts.length} posts
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#1a1a1a] px-5 py-10 text-center">
          <h2 className="mb-1 text-base font-semibold text-[#f5f5f5]">No matching posts</h2>
          <p className="text-sm text-slate-400">Try another tag or search term.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((post) => (
            <BlogPostListCard key={post.id} post={post} />
          ))}
        </div>
      )}
    </div>
  )
}
