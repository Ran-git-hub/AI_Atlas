"use client"

import { useMemo, useState } from "react"
import { Filter, Search, X } from "lucide-react"
import type { AdminBlogPost, BlogPostKind } from "@/lib/types-blog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { toast } from "@/hooks/use-toast"
import { Toaster } from "@/components/ui/toaster"

const ALL = "all"
const VISIBILITY = { visible: "Visible", hidden: "Hidden" } as const
const KINDS: Record<BlogPostKind, string> = { article: "Article", weekly_report: "Weekly" }

/** The database refreshes the public cache at 10:30 and 22:30 UTC and skips changes under 10 minutes old. */
function nextRefreshTime(): string {
  const earliest = Date.now() + 10 * 60 * 1000
  const next = new Date()
  next.setUTCHours(10, 30, 0, 0)
  while (next.getTime() <= earliest) next.setUTCHours(next.getUTCHours() + 12)
  return next.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })
}

function FilterMenu({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (value: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-9 rounded-full border-[#2f2f2f] bg-[#1c1c1c] px-3 text-xs text-[#f5f5f5]"
        >
          <Filter className="mr-1.5 h-3.5 w-3.5" />
          {value === ALL ? label : options[value]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="border-[#2f2f2f] bg-[#181818] text-[#f5f5f5]">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {Object.entries({ [ALL]: "All", ...options }).map(([key, text]) => (
            <DropdownMenuRadioItem key={key} value={key} className="text-xs focus:bg-slate-800">
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AdminBlogTable({ posts: initialPosts }: { posts: AdminBlogPost[] }) {
  const [posts, setPosts] = useState(initialPosts)
  const [search, setSearch] = useState("")
  const [visibility, setVisibility] = useState(ALL)
  const [kind, setKind] = useState(ALL)
  const [savingIds, setSavingIds] = useState<string[]>([])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return posts.filter(
      (post) =>
        (!q || post.title.toLowerCase().includes(q) || post.slug.includes(q)) &&
        (visibility === ALL || post.isVisible === (visibility === "visible")) &&
        (kind === ALL || post.postKind === kind),
    )
  }, [posts, search, visibility, kind])

  const visibleCount = posts.filter((post) => post.isVisible).length

  function setPostVisibility(id: string, isVisible: boolean) {
    setPosts((prev) => prev.map((post) => (post.id === id ? { ...post, isVisible } : post)))
  }

  async function handleChange(post: AdminBlogPost, isVisible: boolean) {
    setPostVisibility(post.id, isVisible)
    setSavingIds((prev) => [...prev, post.id])
    try {
      const res = await fetch(`/api/admin/blog/${encodeURIComponent(post.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isVisible }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
      toast({
        title: `Set to ${isVisible ? "visible" : "hidden"}`,
        description: `The public site should update at the cache refresh on ${nextRefreshTime()}.`,
      })
    } catch (err) {
      setPostVisibility(post.id, post.isVisible)
      toast({
        title: "Failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      })
    } finally {
      setSavingIds((prev) => prev.filter((id) => id !== post.id))
    }
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-3 text-xs">
        <span className="rounded-full bg-green-500/15 px-2.5 py-1 text-green-400">{visibleCount} visible</span>
        <span className="rounded-full bg-red-500/15 px-2.5 py-1 text-red-400">
          {posts.length - visibleCount} hidden
        </span>
        <span className="rounded-full bg-slate-500/15 px-2.5 py-1 text-slate-400">{posts.length} total</span>
      </div>
      <p className="mb-4 text-xs text-[#8a8a8a]">
        Click a title to preview the page. New posts start hidden. Changes reach the public site at a cache refresh, 10:30 or 22:30 UTC. If anything was edited shortly before one, they can wait for the next.
      </p>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title or slug…"
            className="h-9 w-full rounded-full border-[#2f2f2f] bg-[#1c1c1c] pl-9 pr-4 text-sm text-[#f5f5f5] placeholder:text-[#555] sm:max-w-[400px]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <FilterMenu label="Visibility" value={visibility} options={VISIBILITY} onChange={setVisibility} />
          <FilterMenu label="Type" value={kind} options={KINDS} onChange={setKind} />
          {search || visibility !== ALL || kind !== ALL ? (
            <Button
              variant="outline"
              onClick={() => {
                setSearch("")
                setVisibility(ALL)
                setKind(ALL)
              }}
              className="h-9 rounded-full border-[#2f2f2f] bg-[#1c1c1c] px-3 text-xs text-[#8a8a8a] hover:text-[#f5f5f5]"
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#2f2f2f] bg-[#181818]">
        <table className="w-full text-sm">
          <thead className="border-b border-[#2f2f2f] bg-[#0f0f0f]/80">
            <tr className="text-left text-xs text-[#8a8a8a]">
              <th className="px-3 py-2.5 font-medium">Visibility</th>
              <th className="px-3 py-2.5 font-medium">Title</th>
              <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Type</th>
              <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Published</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2f2f2f]">
            {filtered.map((post) => (
              <tr key={post.id} className="hover:bg-white/[0.03]">
                <td className="px-3 py-2">
                  <Select
                    value={post.isVisible ? "visible" : "hidden"}
                    onValueChange={(next) => handleChange(post, next === "visible")}
                    disabled={savingIds.includes(post.id)}
                  >
                    <SelectTrigger
                      aria-label={`Visibility of ${post.title}`}
                      className={`h-7 w-[100px] border-white/15 bg-[#181818] text-xs ${post.isVisible ? "text-green-400" : "text-red-400"}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-white/15 bg-[#181818] text-[#f5f5f5]">
                      {Object.entries(VISIBILITY).map(([key, text]) => (
                        <SelectItem key={key} value={key} className="text-xs focus:bg-slate-800 focus:text-white">
                          {text}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-3 py-2">
                  <a
                    href={`/admin/blog/preview/${post.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className={`line-clamp-2 hover:text-cyan-300 ${post.isVisible ? "text-[#f5f5f5]" : "text-[#8a8a8a]"}`}
                  >
                    {post.title}
                  </a>
                </td>
                <td className="hidden px-3 py-2 text-xs text-[#8a8a8a] sm:table-cell">{KINDS[post.postKind]}</td>
                <td className="hidden whitespace-nowrap px-3 py-2 text-xs tabular-nums text-[#8a8a8a] sm:table-cell">
                  {post.publishedAt.slice(0, 10)}
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-sm text-[#8a8a8a]">
                  No posts match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <Toaster />
    </div>
  )
}
