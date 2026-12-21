"use client"

import { ArrowUp, Search, SlidersHorizontal, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { UseCaseCatalogRow } from "@/lib/types"
import type { RelatedCard } from "@/lib/data"
import type { RelatedUseCase } from "@/lib/related-use-cases"
import type { NewsItem, NewsTakeRender } from "@/lib/types-news"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { NewsListCard } from "@/components/news/news-list-card"
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import {
  NEWS_FORMATS,
  NEWS_TOPICS,
  isNewsFormat,
  isNewsTopic,
  newsFormat,
  newsTopicLabel,
  type NewsFormat,
  type NewsTopic,
} from "@/lib/news-topics"
import { cn } from "@/lib/utils"
import { UseCaseIndexDetailModalPortal } from "@/components/use-cases/use-case-index-detail-modal"

type SortMode = "newest" | "oldest" | "source"

const PAGE_SIZE_OPTIONS = [20, 50, 100]

function newsTime(item: NewsItem): number {
  const iso = item.createdAt ?? item.publishedAt
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase()
}

function matchesQuery(item: NewsItem, query: string): boolean {
  if (!query) return true
  const haystack = `${item.title} ${item.summary} ${item.sourceName} ${item.tags.join(" ")}`.toLowerCase()
  return haystack.includes(query)
}

function sourceOptions(items: NewsItem[]): string[] {
  return Array.from(new Set(items.map((item) => item.sourceName).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b),
  )
}

const URL_CHANGE_EVENT = "signals-filter-change"

function subscribeToUrl(onChange: () => void) {
  window.addEventListener("popstate", onChange)
  window.addEventListener(URL_CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener("popstate", onChange)
    window.removeEventListener(URL_CHANGE_EVENT, onChange)
  }
}

/** Topic and format live in the URL so a filtered view can be shared; the server render shows "All". */
function useUrlFilters(): { topic: NewsTopic | "all"; format: NewsFormat | "all" } {
  const search = useSyncExternalStore(
    subscribeToUrl,
    () => window.location.search,
    () => "",
  )
  const params = new URLSearchParams(search)
  const topic = params.get("topic")
  const format = params.get("format")
  return {
    topic: isNewsTopic(topic) ? topic : "all",
    format: isNewsFormat(format) ? format : "all",
  }
}

function writeUrlFilter(key: "topic" | "format", value: string) {
  const url = new URL(window.location.href)
  if (value === "all") url.searchParams.delete(key)
  else url.searchParams.set(key, value)
  window.history.replaceState(window.history.state, "", url)
  window.dispatchEvent(new Event(URL_CHANGE_EVENT))
}

function countBy<T extends string>(items: NewsItem[], key: (item: NewsItem) => T | null): Map<T, number> {
  const counts = new Map<T, number>()
  for (const item of items) {
    const value = key(item)
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

type FacetOption = { value: string; label: string; count: number }

function FacetList({
  name,
  options,
  selected,
  onSelect,
}: {
  name: string
  options: FacetOption[]
  selected: string
  onSelect: (value: string) => void
}) {
  const max = Math.max(1, ...options.filter((option) => option.value !== "all").map((option) => option.count))
  return (
    <div role="group" aria-label={name}>
      <h2 className="mb-1.5 px-3 text-sm font-semibold text-slate-200">{name}</h2>
      <ul className="space-y-0.5">
        {options.map((option) => {
          const active = selected === option.value
          return (
            <li key={option.value}>
              <button
                type="button"
                aria-pressed={active}
                disabled={option.count === 0 && !active}
                onClick={() => onSelect(option.value)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 disabled:cursor-default disabled:opacity-40",
                  active ? "bg-cyan-500/15 text-cyan-100" : "text-slate-300 enabled:hover:bg-white/[0.05] enabled:hover:text-slate-100",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.label}</span>
                  {option.value !== "all" ? (
                    <span aria-hidden="true" className="mt-1 block h-1 rounded-full bg-white/[0.06]">
                      <span
                        className={cn("block h-full rounded-full", active ? "bg-cyan-400" : "bg-cyan-500/40")}
                        style={{ width: `${Math.max(2, (option.count / max) * 100)}%` }}
                      />
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 tabular-nums text-slate-500">{option.count}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ActiveFilter({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-slate-700 bg-[#1a1a1a] px-3 text-sm text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40"
    >
      {label}
      <X className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      <span className="sr-only">Remove filter</span>
    </button>
  )
}

export function NewsFeed({
  items,
  takeRenders = {},
}: {
  items: NewsItem[]
  takeRenders?: Record<string, NewsTakeRender>
}) {
  const [query, setQuery] = useState("")
  const [source, setSource] = useState("all")
  const { topic, format } = useUrlFilters()
  const [sort, setSort] = useState<SortMode>("newest")
  const [pageIndex, setPageIndex] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [activeDetail, setActiveDetail] = useState<UseCaseCatalogRow | null>(null)
  const [activeRelated, setActiveRelated] = useState<RelatedUseCase[]>([])
  const [detailHistory, setDetailHistory] = useState<{ row: UseCaseCatalogRow; related: RelatedUseCase[] }[]>([])

  const sources = useMemo(() => sourceOptions(items), [items])
  const queryNorm = normalizeText(query)
  // The catalog no longer travels with the page, so both the case and its
  // related list come from the API. It answers with fieldEntries too, which the
  // modal used to fetch separately - one round trip either way.
  // Each detail request takes a number, and only the latest may apply its
  // result; closing the modal or stepping back retires whatever is in flight.
  // Without this a slow response landed regardless: a case closed before it
  // arrived reopened itself, and of two related cases clicked in quick
  // succession, whichever answered last won - and pushed a history entry.
  const detailRequestRef = useRef(0)

  const loadUseCaseDetail = async (id: string): Promise<boolean> => {
    const request = ++detailRequestRef.current
    try {
      const [response, relatedResponse] = await Promise.all([
        fetch(`/api/use-cases/${encodeURIComponent(id)}`),
        fetch(`/api/use-cases/${encodeURIComponent(id)}/related`),
      ])
      if (request !== detailRequestRef.current) return false
      if (!response.ok) {
        console.error("[news] use case fetch", response.status, id)
        return false
      }
      const row = (await response.json()) as UseCaseCatalogRow
      const related = relatedResponse.ok
        ? ((await relatedResponse.json()) as { related: RelatedCard[] }).related
        : []
      if (request !== detailRequestRef.current) return false
      setActiveDetail(row)
      setActiveRelated(related.map((card) => ({ row: card, reasons: [], score: 0 })))
      return true
    } catch (error) {
      console.error("[news] use case fetch", error)
      return false
    }
  }

  const openUseCaseDetail = async (id: string) => {
    const opened = await loadUseCaseDetail(id)
    if (opened) setDetailHistory([])
  }

  const openRelatedDetail = async (row: UseCaseCatalogRow) => {
    const previous = activeDetail
    const previousRelated = activeRelated
    const opened = await loadUseCaseDetail(row.id)
    if (opened && previous) {
      setDetailHistory((history) => [...history, { row: previous, related: previousRelated }])
    }
  }

  const goBackInDetail = () => {
    detailRequestRef.current++
    setDetailHistory((history) => {
      const previous = history.at(-1)
      if (!previous) return history
      setActiveDetail(previous.row)
      setActiveRelated(previous.related)
      return history.slice(0, -1)
    })
  }

  const closeDetail = () => {
    detailRequestRef.current++
    setDetailHistory([])
    setActiveDetail(null)
    setActiveRelated([])
  }

  const baseFiltered = useMemo(
    () =>
      items
        .filter((item) => source === "all" || item.sourceName === source)
        .filter((item) => matchesQuery(item, queryNorm)),
    [items, queryNorm, source],
  )

  const inFormat = useMemo(
    () => baseFiltered.filter((item) => format === "all" || newsFormat(item) === format),
    [baseFiltered, format],
  )
  const topicCounts = useMemo(() => countBy(inFormat, (item) => item.category), [inFormat])
  const formatCounts = useMemo(
    () => countBy(baseFiltered.filter((item) => topic === "all" || item.category === topic), newsFormat),
    [baseFiltered, topic],
  )

  const filtered = useMemo(() => {
    const next = baseFiltered
      .filter((item) => topic === "all" || item.category === topic)
      .filter((item) => format === "all" || newsFormat(item) === format)

    next.sort((a, b) => {
      if (sort === "oldest") return newsTime(a) - newsTime(b)
      if (sort === "source") {
        const bySource = a.sourceName.localeCompare(b.sourceName)
        return bySource || newsTime(b) - newsTime(a)
      }
      return newsTime(b) - newsTime(a)
    })

    return next
  }, [baseFiltered, format, sort, topic])

  const selectTopic = (next: NewsTopic | "all") => {
    writeUrlFilter("topic", next)
    setPageIndex(0)
  }

  const selectFormat = (next: NewsFormat | "all") => {
    writeUrlFilter("format", next)
    setPageIndex(0)
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePageIndex = Math.min(pageIndex, totalPages - 1)
  const pageStart = safePageIndex * pageSize
  const pageEnd = Math.min(pageStart + pageSize, filtered.length)
  const paginated = filtered.slice(pageStart, pageEnd)
  const hasFilters =
    queryNorm !== "" || source !== "all" || sort !== "newest" || topic !== "all" || format !== "all"
  const topicTotal = inFormat.length
  const formatTotal = Array.from(formatCounts.values()).reduce((sum, count) => sum + count, 0)
  const topicOptions: FacetOption[] = [
    { value: "all", label: "All topics", count: topicTotal },
    ...NEWS_TOPICS.map((option) => ({ value: option.value, label: option.label, count: topicCounts.get(option.value) ?? 0 })),
  ]
  const formatOptions: FacetOption[] = [
    { value: "all", label: "All formats", count: formatTotal },
    ...NEWS_FORMATS.map((option) => ({ value: option.value, label: option.label, count: formatCounts.get(option.value) ?? 0 })),
  ]
  const sheetFilterCount = (format !== "all" ? 1 : 0) + (source !== "all" ? 1 : 0) + (sort !== "newest" ? 1 : 0)

  const resetFilters = () => {
    setQuery("")
    setSource("all")
    setSort("newest")
    writeUrlFilter("topic", "all")
    writeUrlFilter("format", "all")
    setPageIndex(0)
  }

  if (pageIndex > totalPages - 1) setPageIndex(totalPages - 1)

  useEffect(() => {
    const updateBackToTop = () => setShowBackToTop(window.scrollY > 520)
    updateBackToTop()
    window.addEventListener("scroll", updateBackToTop, { passive: true })
    return () => window.removeEventListener("scroll", updateBackToTop)
  }, [])

  const paginationControls = (withTopBorder = false) =>
    filtered.length > 0 ? (
      <div
        className={`flex flex-col gap-3 text-sm md:flex-row md:items-center md:justify-between ${
          withTopBorder ? "border-t border-slate-800/80 pt-4" : ""
        }`}
      >
        <p className="text-slate-400">
          Showing {pageStart + 1}–{pageEnd} of {filtered.length}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              setPageSize(Number(value))
              setPageIndex(0)
            }}
          >
            <SelectTrigger className="h-10 w-[120px] border-slate-800 bg-[#1a1a1a] text-slate-100 focus:ring-cyan-500/20">
              <span className="text-slate-100">{pageSize} / page</span>
            </SelectTrigger>
            <SelectContent className="border-slate-800 bg-slate-950 text-slate-100">
              {PAGE_SIZE_OPTIONS.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex h-10 min-w-[76px] items-center justify-center rounded-md border border-slate-800 bg-[#1a1a1a] px-3 text-sm font-medium tabular-nums text-slate-100">
            {safePageIndex + 1} / {totalPages}
          </div>

          <button
            type="button"
            onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
            disabled={safePageIndex === 0}
            className="inline-flex h-10 min-w-[84px] items-center justify-center rounded-md border border-slate-800 bg-[#1a1a1a] px-3 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-slate-800 disabled:hover:text-slate-200"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPageIndex((current) => Math.min(totalPages - 1, current + 1))}
            disabled={safePageIndex >= totalPages - 1}
            className="inline-flex h-10 min-w-[84px] items-center justify-center rounded-md border border-slate-800 bg-[#1a1a1a] px-3 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-slate-800 disabled:hover:text-slate-200"
          >
            Next
          </button>
        </div>
      </div>
    ) : null

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="mb-3 text-slate-600">
          <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z"
            />
          </svg>
        </div>
        <h2 className="mb-1 text-lg font-semibold text-[#f5f5f5]">No news yet</h2>
        <p className="max-w-sm text-xs text-slate-400">
          Signals will appear here once they are published.
        </p>
      </div>
    )
  }

  const sourceSelect = (
    <Select
      value={source}
      onValueChange={(value) => {
        setSource(value)
        setPageIndex(0)
      }}
    >
      <SelectTrigger aria-label="Source" className="h-11 w-full border-slate-800 bg-[#1a1a1a] text-slate-100 focus:ring-cyan-500/20">
        <SelectValue placeholder="Source" />
      </SelectTrigger>
      <SelectContent className="border-slate-800 bg-slate-950 text-slate-100">
        <SelectItem value="all">All sources</SelectItem>
        {sources.map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  const sortSelect = (
    <Select
      value={sort}
      onValueChange={(value) => {
        setSort(value as SortMode)
        setPageIndex(0)
      }}
    >
      <SelectTrigger aria-label="Sort" className="h-11 w-full border-slate-800 bg-[#1a1a1a] text-slate-100 focus:ring-cyan-500/20">
        <SelectValue placeholder="Sort" />
      </SelectTrigger>
      <SelectContent className="border-slate-800 bg-slate-950 text-slate-100">
        <SelectItem value="newest">Newest first</SelectItem>
        <SelectItem value="oldest">Oldest first</SelectItem>
        <SelectItem value="source">By source</SelectItem>
      </SelectContent>
    </Select>
  )

  const fieldLabel = "mb-1.5 block px-3 text-sm font-semibold text-slate-200"

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside aria-label="Filters" className="hidden lg:block">
        <div className="sticky top-4 max-h-[calc(100dvh-2rem)] space-y-6 overflow-y-auto overscroll-contain pb-2 [scrollbar-width:thin]">
          <div className="flex min-h-11 items-center justify-between gap-2 border-b border-slate-800/80 px-3 pb-2">
            <span className="text-base font-semibold text-slate-100">Filters</span>
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasFilters}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 disabled:invisible"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Clear all
            </button>
          </div>
          <FacetList
            name="Topic"
            options={topicOptions}
            selected={topic}
            onSelect={(value) => selectTopic(value as NewsTopic | "all")}
          />
          <FacetList
            name="Format"
            options={formatOptions}
            selected={format}
            onSelect={(value) => selectFormat(value as NewsFormat | "all")}
          />
          <div>
            <span className={fieldLabel}>Source</span>
            {sourceSelect}
          </div>
          <div>
            <span className={fieldLabel}>Sort</span>
            {sortSelect}
          </div>
          {showBackToTop ? (
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-md border border-cyan-500/35 bg-[#101820] text-sm font-medium text-cyan-200 transition-colors hover:border-cyan-400/70 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/45"
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
              Back to top
            </button>
          ) : null}
        </div>
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPageIndex(0)
              }}
              placeholder="Search signals"
              aria-label="Search signals"
              className="h-11 border-slate-800 bg-[#1a1a1a] pl-11 text-base text-slate-100 placeholder:text-slate-500 focus-visible:border-cyan-500/60 focus-visible:ring-cyan-500/20 md:text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md border border-slate-800 bg-[#1a1a1a] px-3.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 lg:hidden"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Filters
            {sheetFilterCount > 0 ? (
              <span className="rounded-full bg-cyan-500/20 px-1.5 text-xs tabular-nums text-cyan-200">{sheetFilterCount}</span>
            ) : null}
          </button>
        </div>

        <ul aria-label="Topic" className="flex flex-wrap gap-2 lg:hidden">
          {topicOptions.map((option) => {
            const active = topic === option.value
            const short = option.value === "all" ? "All" : NEWS_TOPICS.find((t) => t.value === option.value)?.short ?? option.label
            return (
              <li key={option.value}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectTopic(option.value as NewsTopic | "all")}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40",
                    active
                      ? "border-cyan-400/70 bg-cyan-500/15 text-cyan-100"
                      : "border-slate-800 bg-[#1a1a1a] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300",
                  )}
                >
                  {short}
                  <span className="text-xs tabular-nums text-slate-500">{option.count}</span>
                </button>
              </li>
            )
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-4">
          <p className="mr-1 text-sm font-semibold text-slate-200" aria-live="polite">
            {filtered.length} {filtered.length === 1 ? "signal" : "signals"}
          </p>
          {topic !== "all" ? <ActiveFilter label={newsTopicLabel(topic)} onClear={() => selectTopic("all")} /> : null}
          {format !== "all" ? (
            <ActiveFilter
              label={NEWS_FORMATS.find((option) => option.value === format)?.label ?? format}
              onClear={() => selectFormat("all")}
            />
          ) : null}
          {source !== "all" ? (
            <ActiveFilter
              label={source}
              onClear={() => {
                setSource("all")
                setPageIndex(0)
              }}
            />
          ) : null}
          {hasFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-9 px-2 text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-100"
            >
              Clear all
            </button>
          ) : null}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#1a1a1a] px-5 py-10 text-center">
            <h2 className="mb-1 text-base font-semibold text-[#f5f5f5]">No matching signals</h2>
            <p className="text-sm text-slate-400">Remove a filter or try another search.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {paginated.map((item) => (
              <NewsListCard
                key={item.id}
                item={item}
                render={takeRenders[item.id]}
                onUseCaseClick={openUseCaseDetail}
              />
            ))}
          </div>
        )}

        {paginationControls(true)}
      </div>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto border-slate-800 bg-[#141414] pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-slate-100">
          <SheetHeader>
            <SheetTitle className="text-slate-100">Filters</SheetTitle>
          </SheetHeader>
          <div className="space-y-6 px-4">
            <FacetList
              name="Format"
              options={formatOptions}
              selected={format}
              onSelect={(value) => selectFormat(value as NewsFormat | "all")}
            />
            <div>
              <span className={fieldLabel}>Source</span>
              {sourceSelect}
            </div>
            <div>
              <span className={fieldLabel}>Sort</span>
              {sortSelect}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={resetFilters}
                className="h-11 flex-1 rounded-md border border-slate-700 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-500/40"
              >
                Clear all
              </button>
              <SheetClose asChild>
                <button
                  type="button"
                  className="h-11 flex-[2] rounded-md bg-cyan-500 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
                >
                  Show {filtered.length} {filtered.length === 1 ? "signal" : "signals"}
                </button>
              </SheetClose>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {activeDetail ? (
        <UseCaseIndexDetailModalPortal
          detail={activeDetail}
          relatedUseCases={activeRelated}
          onRelatedUseCaseClick={openRelatedDetail}
          onBack={goBackInDetail}
          canGoBack={detailHistory.length > 0}
          onClose={closeDetail}
        />
      ) : null}

      {showBackToTop && !activeDetail ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] z-40 inline-flex lg:hidden h-10 items-center justify-center gap-1.5 rounded-full border border-cyan-500/35 bg-[#101820]/95 px-3 text-xs font-semibold text-cyan-200 shadow-[0_14px_36px_rgba(0,0,0,0.35)] transition-colors hover:border-cyan-400/70 hover:bg-[#13222b] hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/45"
          aria-label="Back to top"
          title="Back to top"
        >
          <ArrowUp className="h-4 w-4" />
          Top
        </button>
      ) : null}
    </div>
  )
}
