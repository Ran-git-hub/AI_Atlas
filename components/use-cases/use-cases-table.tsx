"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table"
import {
  ArrowUpDown,
  Building2,
  Calendar,
  Columns3,
  ExternalLink,
  Filter,
  Globe2,
  Layers3,
  MapPin,
  TrendingUp,
  X,
} from "lucide-react"
import type { UseCaseCatalogRow } from "@/lib/types"
import { isUseCasePendingValidation, USE_CASE_STATUSES, useCaseDisplayName } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { AtlasAppTopRow } from "@/components/atlas-app-top-row"
import { AdvancedFilterDateField } from "@/components/use-cases/advanced-filter-date-field"
import { AtlasSiteFooter } from "@/components/atlas-site-footer"
import { Toaster } from "@/components/ui/toaster"
import { toast } from "@/hooks/use-toast"
import { UseCaseIndexDetailModalPortal } from "@/components/use-cases/use-case-index-detail-modal"

import { formatAtlasDate } from "@/lib/format-date"
import { httpUrlOrNull } from "@/lib/safe-url"
import { StatusBadge } from "@/components/status-badge"
type InitialState = {
  q: string
  industry: string
  country: string
  validation: string
  status: string
  sort: string
  page: number
  pageSize: number
  cols: string[]
}

interface UseCasesTableProps {
  rows: UseCaseCatalogRow[]
  initialState: InitialState
  latestDataUpdateCet: string
  initialCaseId?: string
  showInsights?: boolean
  enableStatusChange?: boolean
  showStatusColumn?: boolean
  showPendingOnly?: boolean
  showStatusFilter?: boolean
}

type TableDensity = "compact" | "comfortable"

const MAX_RECENT_FILTER_PICKS = 5
const RECENT_INDUSTRIES_KEY = "use-cases:recent-filter-industries:v1"
const RECENT_COUNTRIES_KEY = "use-cases:recent-filter-countries:v1"
const TABLE_DENSITY_STORAGE_KEY = "use-cases:table-density:v1"
const UNCATEGORIZED_INDUSTRY = "Uncategorized"

function displayIndustry(value: string | null | undefined): string {
  return value?.trim() || UNCATEGORIZED_INDUSTRY
}

function loadRecentFilterPicks(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map((v) => String(v)).filter(Boolean).slice(0, MAX_RECENT_FILTER_PICKS)
  } catch {
    return []
  }
}

function persistRecentFilterPicks(key: string, values: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(values.slice(0, MAX_RECENT_FILTER_PICKS)))
  } catch {
    // Ignore storage write failures.
  }
}

function bumpRecentPick(prev: string[], value: string): string[] {
  const v = value.trim()
  if (!v) return prev
  return [v, ...prev.filter((x) => x !== v)].slice(0, MAX_RECENT_FILTER_PICKS)
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return formatAtlasDate(d)
}

/** Same 24h window as globe search / detail panel for use cases. */
function isUseCaseCatalogRowRecent24h(row: UseCaseCatalogRow, nowMs: number): boolean {
  const ts = Date.parse(row.updated_at ?? row.created_at ?? "")
  return Number.isFinite(ts) && nowMs - ts <= 24 * 60 * 60 * 1000
}

function firstNonEmpty(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    const v = value?.trim()
    if (v) return v
  }
  return "—"
}

/** Default hidden when no `cols` query; order matches table columns for URL sync. */
const DEFAULT_HIDDEN_COLUMN_IDS = new Set<string>(["city", "source"])

const ALL_COLUMN_IDS = [
  "title",
  "updated_at",
  "status",
  "company",
  "industry",
  "country",
  "city",
  "source",
] as const

function sortColumnLabel(columnId: string): string {
  const labels: Record<string, string> = {
    title: "Use Case",
    updated_at: "Updated",
    company: "Organization",
    industry: "Industry",
    country: "Country/Region",
    city: "City",
    source: "Source",
  }
  return labels[columnId] ?? columnId.replaceAll("_", " ")
}

type RankedInsight = {
  label: string
  count: number
}

type RelatedUseCase = {
  row: UseCaseCatalogRow
  reasons: string[]
  score: number
}

const RELATED_STOP_WORDS = new Set([
  "about",
  "after",
  "agent",
  "across",
  "also",
  "and",
  "are",
  "artificial",
  "based",
  "case",
  "company",
  "deploy",
  "deployed",
  "deploying",
  "deployment",
  "from",
  "for",
  "into",
  "its",
  "the",
  "this",
  "through",
  "use",
  "uses",
  "using",
  "with",
])

function rankedCounts(values: string[], limit: number): RankedInsight[] {
  const counts = new Map<string, number>()
  for (const value of values) {
    const label = value.trim()
    if (!label) continue
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return Array.from(counts, ([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit)
}

function isWithinDays(value: string | null | undefined, days: number): boolean {
  const ts = Date.parse(value ?? "")
  return Number.isFinite(ts) && Date.now() - ts <= days * 24 * 60 * 60 * 1000
}

function cleanComparable(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? ""
}

function useCaseTokens(row: UseCaseCatalogRow): Set<string> {
  const text = [
    useCaseDisplayName(row),
    row.description,
    row.sector,
    row.industry,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()

  const words = text.match(/[a-z0-9]{3,}/g) ?? []
  return new Set(words.filter((word) => !RELATED_STOP_WORDS.has(word)))
}

function relatedUseCasesFor(
  row: UseCaseCatalogRow,
  rows: UseCaseCatalogRow[],
  limit = 6
): RelatedUseCase[] {
  const baseCompany = cleanComparable(row.company_name || row.company_id)
  const baseIndustry = cleanComparable(row.industry)
  const baseCountry = cleanComparable(row.country)
  const baseCity = cleanComparable(row.city)
  const baseTokens = useCaseTokens(row)

  return rows
    .filter((candidate) => candidate.id !== row.id)
    .map((candidate) => {
      let score = 0
      const reasons: string[] = []
      const company = cleanComparable(candidate.company_name || candidate.company_id)
      const industry = cleanComparable(candidate.industry)
      const country = cleanComparable(candidate.country)
      const city = cleanComparable(candidate.city)

      if (baseCompany && company && baseCompany === company) {
        score += 10
        reasons.push("Same company")
      }
      if (baseIndustry && industry && baseIndustry === industry) {
        score += 7
        reasons.push("Same industry")
      }
      if (baseCountry && country && baseCountry === country) {
        score += 4
        reasons.push("Same country")
      }
      if (baseCity && city && baseCity === city) {
        score += 3
        reasons.push("Same city")
      }

      let sharedTerms = 0
      for (const token of useCaseTokens(candidate)) {
        if (baseTokens.has(token)) sharedTerms += 1
      }
      if (sharedTerms > 0) {
        score += Math.min(sharedTerms, 8)
        if (reasons.length < 2) reasons.push(`${sharedTerms} shared terms`)
      }

      return { row: candidate, reasons, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const bTime = Date.parse(b.row.updated_at ?? b.row.created_at ?? "") || 0
      const aTime = Date.parse(a.row.updated_at ?? a.row.created_at ?? "") || 0
      return bTime - aTime
    })
    .slice(0, limit)
}

export function UseCasesTable({
  rows: rawRows,
  initialState,
  latestDataUpdateCet,
  initialCaseId,
  showInsights = true,
  enableStatusChange = false,
  showStatusColumn = false,
  showPendingOnly = true,
  showStatusFilter = false,
}: UseCasesTableProps) {
  const pathname = usePathname()

  // A status change used to call router.refresh(), which re-rendered
  // /admin/use-cases on the server - an uncached two-page pull of the whole
  // table, 617 kB per click. Applying the new status here instead means the
  // filter, the pending-first sort, the archived row tint and the select
  // itself all read the corrected value without a round trip, because they
  // all read `rows` below. The PATCH still revalidates the public caches.
  const [statusOverrides, setStatusOverrides] = React.useState<Record<string, string>>({})

  const rows = React.useMemo(
    () =>
      rawRows.map((row) =>
        statusOverrides[row.id] ? { ...row, status: statusOverrides[row.id] } : row,
      ),
    [rawRows, statusOverrides],
  )

  const setStatusOverride = React.useCallback((id: string, status: string) => {
    setStatusOverrides((prev) => ({ ...prev, [id]: status }))
  }, [])

  const clearStatusOverride = React.useCallback((id: string) => {
    setStatusOverrides((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }, [])

  React.useEffect(() => {
    const root = document.documentElement
    const hadDark = root.classList.contains("dark")
    if (!hadDark) {
      root.classList.add("dark")
    }
    return () => {
      if (!hadDark) {
        root.classList.remove("dark")
      }
    }
  }, [])

  const [searchInput, setSearchInput] = React.useState(initialState.q)
  const [globalFilter, setGlobalFilter] = React.useState(initialState.q)
  const [industryFilter, setIndustryFilter] = React.useState<string[]>(
    initialState.industry
      ? initialState.industry.split(",").map((v) => v.trim()).filter(Boolean)
      : []
  )
  const [countryFilter, setCountryFilter] = React.useState<string[]>(
    initialState.country
      ? initialState.country.split(",").map((v) => v.trim()).filter(Boolean)
      : []
  )
  const [statusFilter, setStatusFilter] = React.useState<string[]>(
    initialState.status
      ? initialState.status.split(",").map((v) => v.trim()).filter(Boolean)
      : []
  )
  const [cityFilter, setCityFilter] = React.useState("")
  const [orgFilter, setOrgFilter] = React.useState("")
  const [dateAfter, setDateAfter] = React.useState("")
  const [dateBefore, setDateBefore] = React.useState("")
  const [pendingOnly, setPendingOnly] = React.useState(initialState.validation === "pending")
  const [showAdvanced, setShowAdvanced] = React.useState(false)
  const [tableDensity, setTableDensity] = React.useState<TableDensity>("comfortable")
  const [recentIndustryPicks, setRecentIndustryPicks] = React.useState<string[]>([])
  const [recentCountryPicks, setRecentCountryPicks] = React.useState<string[]>([])
  const lastActionToastRef = React.useRef<{ text: string; at: number }>({ text: "", at: 0 })

  const notifyAction = React.useCallback((text: string) => {
    const now = Date.now()
    if (lastActionToastRef.current.text === text && now - lastActionToastRef.current.at < 900) {
      return
    }
    lastActionToastRef.current = { text, at: now }
    toast({
      description: text,
      duration: 1300,
    })
  }, [])

  const setTableDensityPersist = React.useCallback((next: TableDensity) => {
    setTableDensity(next)
    try {
      window.localStorage.setItem(TABLE_DENSITY_STORAGE_KEY, next)
    } catch {
      // Ignore storage write failures.
    }
    notifyAction(next === "compact" ? "Density set to Compact." : "Density set to Comfortable.")
  }, [notifyAction])
  const [sorting, setSorting] = React.useState<SortingState>(() => {
    const [id, dir] = initialState.sort.split(":")
    if (!id) return [{ id: "updated_at", desc: true }]
    return [{ id, desc: dir === "desc" }]
  })
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>(() => {
    const init: VisibilityState = Object.fromEntries(
      ALL_COLUMN_IDS.map((id) => [
        id,
        initialState.cols.length
          ? initialState.cols.includes(id)
          : !DEFAULT_HIDDEN_COLUMN_IDS.has(id),
      ])
    )
    if (showStatusColumn) {
      init.status = true
    }
    return init
  })
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(() => {
    const filters: ColumnFiltersState = []
    if (initialState.industry) filters.push({ id: "industry", value: initialState.industry })
    if (initialState.country) filters.push({ id: "country", value: initialState.country })
    return filters
  })
  const [pagination, setPagination] = React.useState({
    pageIndex: Math.max(initialState.page - 1, 0),
    pageSize: initialState.pageSize,
  })
  const [pageJumpInput, setPageJumpInput] = React.useState(String(Math.max(initialState.page, 1)))
  const [activeDetail, setActiveDetail] = React.useState<UseCaseCatalogRow | null>(null)
  const activeDetailRef = React.useRef<UseCaseCatalogRow | null>(null)
  activeDetailRef.current = activeDetail
  const detailHistoryRef = React.useRef<UseCaseCatalogRow[]>([])
  const [detailHistoryLen, setDetailHistoryLen] = React.useState(0)
  const activeDetailRelated = React.useMemo(
    () => (activeDetail ? relatedUseCasesFor(activeDetail, rows) : []),
    [activeDetail, rows]
  )

  const openDetail = React.useCallback((row: UseCaseCatalogRow) => {
    detailHistoryRef.current = []
    setDetailHistoryLen(0)
    setActiveDetail(row)
  }, [])

  const openRelatedDetail = React.useCallback((row: UseCaseCatalogRow) => {
    const current = activeDetailRef.current
    if (current && current.id !== row.id) {
      detailHistoryRef.current = [...detailHistoryRef.current, current]
      setDetailHistoryLen(detailHistoryRef.current.length)
    }
    setActiveDetail(row)
  }, [])

  const goBackInDetail = React.useCallback(() => {
    const h = detailHistoryRef.current
    const previous = h.at(-1)
    if (!previous) return
    detailHistoryRef.current = h.slice(0, -1)
    setDetailHistoryLen(detailHistoryRef.current.length)
    setActiveDetail(previous)
  }, [])

  const closeDetail = React.useCallback(() => {
    detailHistoryRef.current = []
    setDetailHistoryLen(0)
    setActiveDetail(null)
  }, [])

  const activeDetailId = activeDetail?.id ?? null

  // Deep link: ?case=<id> opens the modal on load. rows already holds the full
  // catalog client-side, so this needs no fetch.
  React.useEffect(() => {
    if (!initialCaseId) return
    const row = rows.find((candidate) => String(candidate.id) === initialCaseId)
    if (row) openDetail(row)
    // Runs once for the id the page was loaded with; later opens come from clicks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleStatusChange = React.useCallback(
    async (id: string, newStatus: string) => {
      const current = activeDetailRef.current
      const previousStatus = current?.id === id ? current.status : undefined
      // Optimistic local update so the modal reflects the new status immediately.
      if (current && current.id === id) {
        setActiveDetail({ ...current, status: newStatus })
      }
      try {
        const res = await fetch(`/api/admin/use-cases/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
        }
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`)
        }
        toast({ title: "Status updated", description: `Set to “${newStatus}”.` })
        setStatusOverride(id, newStatus)
      } catch (err) {
        if (current && current.id === id && previousStatus !== undefined) {
          setActiveDetail({ ...current, status: previousStatus })
        }
        clearStatusOverride(id)
        toast({
          title: "Failed to update status",
          description: err instanceof Error ? err.message : "Unknown error",
          variant: "destructive",
        })
        throw err
      }
    },
    [clearStatusOverride, setStatusOverride],
  )

  const [viewportWidth, setViewportWidth] = React.useState(1024)
  React.useLayoutEffect(() => {
    const update = () => setViewportWidth(window.innerWidth)
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  React.useLayoutEffect(() => {
    try {
      const raw = window.localStorage.getItem(TABLE_DENSITY_STORAGE_KEY)
      if (raw === "compact" || raw === "comfortable") {
        setTableDensity(raw)
        return
      }
      setTableDensity(window.innerWidth < 768 ? "compact" : "comfortable")
    } catch {
      setTableDensity(window.innerWidth < 768 ? "compact" : "comfortable")
    }
  }, [])

  const isMobileTableLayout = viewportWidth < 768
  const titleColumnSize = isMobileTableLayout
    ? Math.max(260, Math.round(Math.min(viewportWidth - 36, 720)))
    : 560
  const titleColumnMinSize = isMobileTableLayout ? 200 : 460

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      setGlobalFilter(searchInput)
    }, 120)
    return () => window.clearTimeout(t)
  }, [searchInput])

  React.useEffect(() => {
    setRecentIndustryPicks(loadRecentFilterPicks(RECENT_INDUSTRIES_KEY))
    setRecentCountryPicks(loadRecentFilterPicks(RECENT_COUNTRIES_KEY))
  }, [])

  React.useEffect(() => {
    setColumnFilters((prev) => {
      const next = prev.filter(
        (f) => f.id !== "industry" && f.id !== "country" && f.id !== "city" && f.id !== "company"
      )
      if (industryFilter.length > 0) next.push({ id: "industry", value: industryFilter })
      if (countryFilter.length > 0) next.push({ id: "country", value: countryFilter })
      if (cityFilter) next.push({ id: "city", value: cityFilter })
      if (orgFilter) next.push({ id: "company", value: orgFilter })
      return next
    })
  }, [industryFilter, countryFilter, cityFilter, orgFilter])

  // The NEW badge is decided in the browser after mount, never during render.
  // /use-cases is prerendered and kept for a day, so a Date.now() at render time
  // ran when the page was generated: a case updated 20h before generation kept
  // its badge for up to 48h, and a visitor whose clock had crossed the 24h line
  // hydrated a different badge from the one in the HTML, which React reports as
  // a mismatch and re-renders. Null until mounted, so server and first client
  // render agree on "no badge".
  const [nowMs, setNowMs] = React.useState<number | null>(null)
  React.useEffect(() => setNowMs(Date.now()), [])

  const columns = React.useMemo<ColumnDef<UseCaseCatalogRow>[]>(
    () => [
      {
        id: "title",
        accessorFn: (row) => useCaseDisplayName(row),
        size: titleColumnSize,
        minSize: titleColumnMinSize,
        maxSize: 2200,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Use Case
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => {
          const isNew = nowMs !== null && isUseCaseCatalogRowRecent24h(row.original, nowMs)
          const isPending = isUseCasePendingValidation(row.original)
          return (
            <div
              className={cn(
                "w-full min-w-0",
                tableDensity === "comfortable" && "space-y-1 md:space-y-1.5"
              )}
            >
              <div
                className={cn(
                  "flex min-w-0 flex-wrap items-center",
                  tableDensity === "compact" ? "gap-1" : "gap-1.5"
                )}
              >
                <button
                  type="button"
                  onClick={() => openDetail(row.original)}
                  className={cn(
                    "min-w-0 cursor-pointer overflow-hidden text-left text-ellipsis whitespace-normal break-words font-medium [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]",
                    tableDensity === "compact"
                      ? "text-[13px] leading-5 md:text-sm"
                      : "text-sm leading-6 md:text-[15px] md:leading-7"
                  )}
                  style={{
                    color: "#43cc93",
                    textDecoration: "underline",
                    textDecorationColor: "rgba(67,204,147,0.3)",
                    textUnderlineOffset: 3,
                  }}
                >
                  {useCaseDisplayName(row.original)}
                </button>
                {isNew ? (
                  <StatusBadge kind="new" compact={tableDensity === "compact"} className="px-1.5" />
                ) : null}
                {isPending ? (
                  <StatusBadge kind="pending" compact={tableDensity === "compact"} className="px-1.5 tracking-wide" />
                ) : null}
              </div>
              <div
                className={cn(
                  "overflow-hidden text-ellipsis whitespace-normal break-words text-[#8a8a8a] [display:-webkit-box] [-webkit-box-orient:vertical]",
                  tableDensity === "compact"
                    ? "[-webkit-line-clamp:2] text-[11px] leading-snug md:text-xs"
                    : "[-webkit-line-clamp:2] text-xs leading-relaxed md:[-webkit-line-clamp:3]"
                )}
              >
                {firstNonEmpty(row.original.description, row.original.sector)}
              </div>
            </div>
          )
        },
        enableHiding: false,
      },
      {
        id: "updated_at",
        accessorFn: (row) => row.updated_at ?? row.created_at ?? "",
        sortingFn: (rowA, rowB) => {
          const ts = (row: UseCaseCatalogRow) =>
            Date.parse(row.updated_at ?? row.created_at ?? "") || 0
          const a = ts(rowA.original)
          const b = ts(rowB.original)
          return a === b ? 0 : a < b ? -1 : 1
        },
        size: 160,
        minSize: 130,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Updated
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => (
          <span
            className={cn(
              "text-[#8a8a8a]",
              tableDensity === "compact"
                ? "text-[11px] leading-tight md:text-xs"
                : "text-xs leading-relaxed"
            )}
          >
            {formatDate(row.original.updated_at ?? row.original.created_at)}
          </span>
        ),
      },
      ...(showStatusColumn
        ? [
            {
              id: "status",
              accessorFn: (row: UseCaseCatalogRow) => row.status ?? "",
              size: 150,
              minSize: 130,
              enableSorting: false,
              header: () => <span className="text-[#b3b3b3]">Status</span>,
              cell: ({ row }: { row: { original: UseCaseCatalogRow } }) => (
                <StatusSelectCell
                  id={row.original.id}
                  value={row.original.status ?? ""}
                  onChanged={setStatusOverride}
                />
              ),
            },
          ]
        : []),
      {
        id: "company",
        accessorFn: (row) => firstNonEmpty(row.company_name, row.company_id),
        size: 220,
        minSize: 160,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Organization
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => (
          <div
            className={cn(
              "whitespace-normal break-words text-[#f5f5f5]",
              tableDensity === "compact"
                ? "text-xs leading-snug md:text-sm"
                : "text-sm leading-relaxed"
            )}
          >
            {firstNonEmpty(row.original.company_name, row.original.company_id)}
          </div>
        ),
      },
      {
        id: "industry",
        accessorFn: (row) => displayIndustry(row.industry),
        filterFn: (row, _id, value) => {
          const selected = Array.isArray(value) ? (value as string[]) : []
          if (selected.length === 0) return true
          const current = displayIndustry(row.original.industry)
          return selected.includes(current)
        },
        size: 180,
        minSize: 140,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Industry
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => (
          <div
            className={cn(
              "whitespace-normal break-words text-[#f5f5f5]",
              tableDensity === "compact"
                ? "text-xs leading-snug md:text-sm"
                : "text-sm leading-relaxed"
            )}
          >
            {displayIndustry(row.original.industry)}
          </div>
        ),
      },
      {
        id: "country",
        accessorFn: (row) => row.country ?? "",
        filterFn: (row, _id, value) => {
          const selected = Array.isArray(value) ? (value as string[]) : []
          if (selected.length === 0) return true
          const current = row.original.country?.trim() ?? ""
          return selected.includes(current)
        },
        size: 140,
        minSize: 120,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Country/Region
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => (
          <div
            className={cn(
              "whitespace-normal break-words text-[#f5f5f5]",
              tableDensity === "compact"
                ? "text-xs leading-snug md:text-sm"
                : "text-sm leading-relaxed"
            )}
          >
            {row.original.country ?? ""}
          </div>
        ),
      },
      {
        id: "city",
        accessorFn: (row) => row.city ?? "",
        size: 140,
        minSize: 120,
        header: ({ column }) => (
          <Button
            variant="ghost"
            className="-ml-3 text-[#b3b3b3] hover:bg-transparent hover:text-[#d8d8d8] focus-visible:ring-0"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            City
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
      },
      {
        id: "source",
        accessorFn: (row) => firstNonEmpty(row.reference_url, row.url, row.website_url),
        size: 120,
        minSize: 100,
        header: "Source",
        cell: ({ row }) => {
          // The first field that is a real http(s) URL, as the case page's
          // own "View source" button picks it.
          const href =
            httpUrlOrNull(row.original.reference_url) ??
            httpUrlOrNull(row.original.url) ??
            httpUrlOrNull(row.original.website_url)
          if (!href) return <span style={{ color: "#8a8a8a" }}>—</span>
          return (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: tableDensity === "compact" ? 11 : 12,
                color: "#43cc93",
                textDecoration: "underline",
                textDecorationColor: "rgba(67,204,147,0.4)",
                textUnderlineOffset: 3,
              }}
            >
              Open
              <ExternalLink style={{ width: 12, height: 12 }} />
            </a>
          )
        },
      },
    ],
    [nowMs, openDetail, setStatusOverride, showStatusColumn, tableDensity, titleColumnMinSize, titleColumnSize]
  )

  const statusFilteredRows = React.useMemo(() => {
    let result = rows
    if (pendingOnly) result = result.filter(isUseCasePendingValidation)
    if (statusFilter.length > 0) {
      result = result.filter((row) => statusFilter.includes(row.status ?? ""))
    }
    return result
  }, [pendingOnly, statusFilter, rows])

  // eslint-disable-next-line react-hooks/incompatible-library -- known TanStack Table limitation (returns non-memoizable functions); React Compiler is not enabled in next.config.mjs, and skipping this component is the safe outcome if it is
  const table = useReactTable({
    data: statusFilteredRows,
    columns,
    autoResetPageIndex: false,
    defaultColumn: {
      size: 160,
      minSize: 100,
      maxSize: 1600,
    },
    state: {
      sorting,
      globalFilter,
      columnFilters,
      pagination,
      columnVisibility,
    },
    columnResizeMode: "onChange",
    onSortingChange: (updater) => {
      setSorting((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater
        const col = next[0]
        if (!col?.id) {
          notifyAction("Sorting reset.")
        } else {
          const label = sortColumnLabel(col.id)
          notifyAction(
            `Sorted by ${label}${col.id === "updated_at" && !col.desc ? " (oldest first)" : col.desc ? " (descending)" : " (ascending)"}`
          )
        }
        return next
      })
    },
    onGlobalFilterChange: (value) => setGlobalFilter(value),
    onColumnFiltersChange: (updater) => {
      const next = typeof updater === "function" ? updater(columnFilters) : updater
      setColumnFilters(next)
    },
    onPaginationChange: setPagination,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, filterValue) => {
      const q = String(filterValue || "").trim().toLowerCase()
      if (!q) return true

      const dateStr = row.original.updated_at ?? row.original.created_at ?? ""
      if (dateAfter || dateBefore) {
        const ts = dateStr ? Date.parse(dateStr) : NaN
        if (dateAfter && (Number.isNaN(ts) || ts < new Date(dateAfter).getTime())) return false
        if (dateBefore && (Number.isNaN(ts) || ts > new Date(dateBefore + "T23:59:59").getTime()))
          return false
      }

      const blob = [
        useCaseDisplayName(row.original),
        row.original.description,
        row.original.industry,
        row.original.country,
        row.original.city,
        row.original.company_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return blob.includes(q)
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  const filteredRowsRaw = table.getRowModel().rows

  // Always sort pending rows to the top, regardless of active sort column.
  const displayRows = React.useMemo(() => {
    const pending: typeof filteredRowsRaw = []
    const rest: typeof filteredRowsRaw = []
    for (const row of filteredRowsRaw) {
      if (row.original.status === "pending") {
        pending.push(row)
      } else {
        rest.push(row)
      }
    }
    return [...pending, ...rest]
  }, [filteredRowsRaw])

  const filteredRows = table.getFilteredRowModel().rows
  const filteredRowCount = filteredRows.length

  const filteredOriginals = React.useMemo(
    () => filteredRows.map((r) => r.original),
    [filteredRows]
  )

  const dateFilteredRows = React.useMemo(() => {
    if (!dateAfter && !dateBefore) return filteredOriginals
    return filteredOriginals.filter((row) => {
      const dateStr = row.updated_at ?? row.created_at ?? ""
      const ts = dateStr ? Date.parse(dateStr) : NaN
      if (Number.isNaN(ts)) return false
      if (dateAfter && ts < new Date(dateAfter).getTime()) return false
      if (dateBefore && ts > new Date(dateBefore + "T23:59:59").getTime()) return false
      return true
    })
  }, [filteredOriginals, dateAfter, dateBefore])

  const insightRows = dateAfter || dateBefore ? dateFilteredRows : filteredOriginals

  const insightStats = React.useMemo(() => {
    const recent30 = insightRows.filter((row) =>
      isWithinDays(row.updated_at ?? row.created_at, 30)
    ).length
    const topIndustries = rankedCounts(
      insightRows.map((row) => displayIndustry(row.industry)),
      3
    )
    const topCountries = rankedCounts(
      insightRows.map((row) => row.country ?? ""),
      3
    )

    return {
      recent30,
      topIndustries,
      topCountries,
      shareOfDataset: rows.length > 0 ? Math.round((insightRows.length / rows.length) * 100) : 0,
    }
  }, [insightRows, rows.length])

  const kpiStats = React.useMemo(() => {
    const data = insightRows
    const orgs = new Set<string>()
    const inds = new Set<string>()
    const ctrs = new Set<string>()
    for (const r of data) {
      const org = (r.company_name ?? r.company_id ?? "").trim()
      if (org) orgs.add(org)
      inds.add(displayIndustry(r.industry))
      const ctr = (r.country ?? "").trim()
      if (ctr) ctrs.add(ctr)
    }
    return {
      filtered: data.length,
      total: rows.length,
      orgs: orgs.size,
      industries: inds.size,
      countries: ctrs.size,
    }
  }, [insightRows, rows.length])

  const activeQuerySummary = React.useMemo(() => {
    const parts: string[] = []
    if (filteredRowCount === rows.length) {
      parts.push(
        `Showing ${filteredRowCount.toLocaleString()} result${filteredRowCount === 1 ? "" : "s"}`
      )
    } else {
      parts.push(
        `Showing ${filteredRowCount.toLocaleString()} of ${rows.length.toLocaleString()} results`
      )
    }
    if (isMobileTableLayout) {
      parts.push(
        `${kpiStats.orgs.toLocaleString()} ${kpiStats.orgs === 1 ? "organization" : "organizations"}`,
        `${kpiStats.industries.toLocaleString()} industr${kpiStats.industries === 1 ? "y" : "ies"}`,
        `${kpiStats.countries.toLocaleString()} ${kpiStats.countries === 1 ? "country/region" : "countries/regions"}`
      )
    } else {
      parts.push(
        `${kpiStats.orgs.toLocaleString()} ${kpiStats.orgs === 1 ? "organization" : "organizations"}`,
        `${kpiStats.industries.toLocaleString()} industr${kpiStats.industries === 1 ? "y" : "ies"}`,
        `${kpiStats.countries.toLocaleString()} ${kpiStats.countries === 1 ? "country/region" : "countries/regions"}`
      )
    }
    if (industryFilter.length > 0) {
      parts.push(
        `${industryFilter.length} ${industryFilter.length === 1 ? "industry" : "industries"}`
      )
    }
    if (countryFilter.length > 0) {
      parts.push(
        `${countryFilter.length} ${countryFilter.length === 1 ? "country/region" : "countries/regions"}`
      )
    }
    if (pendingOnly) {
      parts.push("To be validated")
    }
    const q = globalFilter.trim()
    if (q) {
      parts.push(q.length > 40 ? `matching "${q.slice(0, 40)}…"` : `matching "${q}"`)
    }
    const col = sorting[0]
    const isDefaultUpdatedDesc = !col || (col.id === "updated_at" && col.desc)
    if (isDefaultUpdatedDesc) {
      parts.push(isMobileTableLayout ? "by Updated" : "sorted by Updated")
    } else if (col && col.id === "updated_at" && !col.desc) {
      parts.push(
        isMobileTableLayout ? "Updated (oldest)" : "sorted by Updated (oldest first)"
      )
    } else if (col) {
      const label = sortColumnLabel(col.id)
      parts.push(
        isMobileTableLayout
          ? `${label} (${col.desc ? "↓" : "↑"})`
          : `sorted by ${label} (${col.desc ? "descending" : "ascending"})`
      )
    }
    return parts.join(" · ")
  }, [
    countryFilter,
    filteredRowCount,
    globalFilter,
    industryFilter,
    isMobileTableLayout,
    kpiStats.countries,
    kpiStats.industries,
    kpiStats.orgs,
    pendingOnly,
    rows.length,
    sorting,
  ])

  const industries = React.useMemo(
    () =>
      Array.from(new Set(rows.map((r) => displayIndustry(r.industry)))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows]
  )
  const countries = React.useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.country?.trim()).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows]
  )
  const cities = React.useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.city?.trim()).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows]
  )
  const organizations = React.useMemo(
    () =>
      Array.from(
        new Set(
          rows
            .map((r) => (r.company_name ?? r.company_id ?? "").trim())
            .filter(Boolean) as string[]
        )
      ).sort((a, b) => a.localeCompare(b)),
    [rows]
  )

  const activeFilterCount =
    (searchInput.trim() ? 1 : 0) +
    (pendingOnly ? 1 : 0) +
    industryFilter.length +
    countryFilter.length +
    statusFilter.length +
    (cityFilter ? 1 : 0) +
    (orgFilter ? 1 : 0) +
    (dateAfter ? 1 : 0) +
    (dateBefore ? 1 : 0)

  const advancedFilterCount =
    (cityFilter ? 1 : 0) + (orgFilter ? 1 : 0) + (dateAfter ? 1 : 0) + (dateBefore ? 1 : 0)

  const hasAnyDatasetRows = rows.length > 0
  const hasBaseFilters =
    Boolean(searchInput.trim()) || industryFilter.length > 0 || countryFilter.length > 0
  const hasAdvancedFilters =
    Boolean(cityFilter) || Boolean(orgFilter) || Boolean(dateAfter) || Boolean(dateBefore)

  const emptyStateCopy = React.useMemo(() => {
    if (!hasAnyDatasetRows && activeFilterCount === 0) {
      return {
        title: "Data not available right now",
        description:
          "The use case dataset is temporarily unavailable or still loading. Please refresh in a moment, or return later.",
      }
    }
    if (hasAdvancedFilters && !hasBaseFilters) {
      return {
        title: "No results for advanced filters",
        description:
          "City, Organization, or date range is too restrictive. Clear advanced filters or start with Industry/Country/Region first.",
      }
    }
    return {
      title: "No use cases found",
      description:
        "Try broadening filters, removing date limits, or testing a shorter search phrase to find matches.",
    }
  }, [activeFilterCount, hasAdvancedFilters, hasAnyDatasetRows, hasBaseFilters])

  const applyExampleQuery = React.useCallback((query: string) => {
    setSearchInput(query)
    setGlobalFilter(query)
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
  }, [])

  const totalPages = Math.max(table.getPageCount(), 1)
  const currentPage = table.getState().pagination.pageIndex + 1

  // A page past the end is pulled back to the last one. autoResetPageIndex is
  // off, so nothing else does it: a shared ?page=9 on a filter that now has 4
  // pages, or the last admin page emptied by triage, rendered "No use cases
  // found - try broadening filters" beside a header counting 64 results.
  React.useEffect(() => {
    if (pagination.pageIndex > totalPages - 1) {
      setPagination((prev) => ({ ...prev, pageIndex: totalPages - 1 }))
    }
  }, [pagination.pageIndex, totalPages])

  React.useEffect(() => {
    setPageJumpInput(String(currentPage))
  }, [currentPage])

  const commitPageJump = React.useCallback(() => {
    const parsed = Number.parseInt(pageJumpInput, 10)
    const safePage = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), totalPages) : currentPage
    setPageJumpInput(String(safePage))
    if (safePage !== currentPage) {
      setPagination((prev) => ({ ...prev, pageIndex: safePage - 1 }))
      notifyAction(`Jumped to page ${safePage}.`)
    }
  }, [currentPage, notifyAction, pageJumpInput, totalPages])

  function clearAllFilters() {
    setSearchInput("")
    setGlobalFilter("")
    setIndustryFilter([])
    setCountryFilter([])
    setCityFilter("")
    setOrgFilter("")
    setDateAfter("")
    setDateBefore("")
    setPendingOnly(false)
    setStatusFilter([])
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    notifyAction("All filters cleared.")
  }

  const applyIndustryInsight = React.useCallback((industry: string) => {
    setIndustryFilter([industry])
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    notifyAction(`Industry insight applied: ${industry}.`)
  }, [notifyAction])

  const applyCountryInsight = React.useCallback((country: string) => {
    setCountryFilter([country])
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    notifyAction(`Country/Region insight applied: ${country}.`)
  }, [notifyAction])

  // The URL is written only once the state has moved away from what it was on
  // mount. On mount the state was just derived from the URL (or from defaults
  // while a parent is still about to read it), so writing it back adds nothing
  // - and on the prerendered /use-cases it did harm: this effect runs before
  // the parent UseCasesTableFromUrl's own effect, so it replaced an incoming
  // ?q=/?industry=/?case= link with the defaults before the parent could read
  // it, and every filtered link opened unfiltered. Comparing against the mount
  // query rather than skipping the first run also survives Strict Mode, which
  // runs mount effects twice.
  const mountQueryRef = React.useRef<string | null>(null)
  const urlSyncActiveRef = React.useRef(false)

  React.useEffect(() => {
    const params = new URLSearchParams()
    // Rebuilt from scratch on every change, so `case` has to be written here or
    // the next filter/pagination edit would strip it.
    if (activeDetailId) params.set("case", activeDetailId)
    if (globalFilter.trim()) params.set("q", globalFilter.trim())
    if (industryFilter.length > 0) params.set("industry", industryFilter.join(","))
    if (countryFilter.length > 0) params.set("country", countryFilter.join(","))
    if (pendingOnly) params.set("validation", "pending")
    if (statusFilter.length > 0) params.set("status", statusFilter.join(","))
    if (sorting[0]?.id) {
      params.set("sort", `${sorting[0].id}:${sorting[0].desc ? "desc" : "asc"}`)
    }
    params.set("page", String(pagination.pageIndex + 1))
    params.set("pageSize", String(pagination.pageSize))
    const visibleCols = ALL_COLUMN_IDS.filter((id) => columnVisibility[id] !== false)
    params.set("cols", visibleCols.join(","))
    const query = params.toString()
    if (!urlSyncActiveRef.current) {
      if (mountQueryRef.current === null) mountQueryRef.current = query
      if (query === mountQueryRef.current) return
      urlSyncActiveRef.current = true
    }
    const nextUrl = query ? `${pathname}?${query}` : pathname
    const currentQuery = typeof window !== "undefined" ? window.location.search.slice(1) : ""
    if (currentQuery !== query) {
      // Not router.replace: that is a Next navigation, so every filter, sort,
      // column or page edit re-rendered this route on the server - on
      // /admin/use-cases an uncached two-page pull of the whole table, 617 kB
      // a time. The filter state all lives in this component; the URL exists
      // only so a reload or a shared link can restore it, which
      // history.replaceState does without any re-render.
      window.history.replaceState(null, "", nextUrl)
    }
  }, [
    activeDetailId,
    globalFilter,
    industryFilter,
    countryFilter,
    pendingOnly,
    statusFilter,
    columnVisibility,
    sorting,
    pagination.pageIndex,
    pagination.pageSize,
    pathname,
  ])

  return (
    <div className="text-[#f5f5f5]">
      <div>
        <h1 className="sr-only">
          AI Atlas - Daily updates on real-world AI Signals and Use Cases worldwide
        </h1>
        <AtlasAppTopRow activeView="use-cases" />
      </div>

      <div className="mt-2.5 flex flex-col gap-3">
        {showInsights ? (
          <section
            className="grid gap-2 md:grid-cols-3"
            aria-label="Use case insights"
          >
            <InsightMetric
              icon={<TrendingUp className="h-4 w-4" aria-hidden />}
              label="Recent 30 Days"
              value={insightStats.recent30.toLocaleString()}
              detail="updated in the last 30 days"
            />
            <InsightRankList
              icon={<Layers3 className="h-4 w-4" aria-hidden />}
              label="Top industries"
              items={insightStats.topIndustries}
              emptyLabel="No industries in this view"
              onPick={applyIndustryInsight}
            />
            <InsightRankList
              icon={<Globe2 className="h-4 w-4" aria-hidden />}
              label="Top countries/regions"
              items={insightStats.topCountries}
              emptyLabel="No countries/regions in this view"
              onPick={applyCountryInsight}
            />
          </section>
        ) : null}

        {/* Toolbar */}
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <Input
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value)
              setPagination((prev) => ({ ...prev, pageIndex: 0 }))
            }}
            placeholder="Search Use Case / Organization / Industry ..."
            className="h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 py-0 text-base leading-none text-white placeholder:text-[#f5f5f5] focus-visible:border-cyan-500/60 focus-visible:ring-cyan-500/25 md:h-9 md:w-[535px] md:text-sm"
          />
          <div className="grid grid-cols-2 gap-2 md:ml-auto md:flex md:flex-row md:items-center md:justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 px-3 py-0 text-sm leading-none text-white hover:border-cyan-500/60 hover:bg-slate-700/60 md:h-9 md:w-[185px]"
                >
                  <span className="flex w-full min-w-0 items-center justify-center gap-2">
                    <Filter className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">
                      {industryFilter.length > 0
                        ? `${industryFilter.length} Industries`
                        : "Filter by Industry"}
                    </span>
                  </span>
                </Button>
              </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[608px] overflow-y-auto border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-slate-800/70 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-cyan-500/65 hover:[&::-webkit-scrollbar-thumb]:bg-cyan-400/80">
              <DropdownMenuCheckboxItem
                className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                checked={industryFilter.length === 0}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={() => {
                  setIndustryFilter([])
                  setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                  notifyAction("Industry filter cleared.")
                }}
              >
                All industries
              </DropdownMenuCheckboxItem>
              {industries.map((industry) => (
                <DropdownMenuCheckboxItem
                  key={industry}
                  className="w-full text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                  checked={industryFilter.includes(industry)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setRecentIndustryPicks((prev) => {
                        const next = bumpRecentPick(prev, industry)
                        persistRecentFilterPicks(RECENT_INDUSTRIES_KEY, next)
                        return next
                      })
                    }
                    setIndustryFilter((prev) =>
                      checked ? [...prev, industry] : prev.filter((v) => v !== industry)
                    )
                    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                    notifyAction(
                      checked
                        ? `Industry filter applied: ${industry}.`
                        : `Industry filter removed: ${industry}.`
                    )
                  }}
                >
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2 pr-1">
                    <span className="min-w-0 truncate">{industry}</span>
                    {recentIndustryPicks.includes(industry) ? (
                      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-cyan-300/90">
                        Recent
                      </span>
                    ) : null}
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 px-3 py-0 text-sm leading-none text-white hover:border-cyan-500/60 hover:bg-slate-700/60 md:h-9 md:w-[175px]"
              >
                <span className="flex w-full min-w-0 items-center justify-center gap-2">
                  <Filter className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">
                    {countryFilter.length > 0
                      ? `${countryFilter.length} Countries/Regions`
                      : "Filter by Country/Region"}
                  </span>
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[608px] overflow-y-auto border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-slate-800/70 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-cyan-500/65 hover:[&::-webkit-scrollbar-thumb]:bg-cyan-400/80">
              <DropdownMenuCheckboxItem
                className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                checked={countryFilter.length === 0}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={() => {
                  setCountryFilter([])
                  setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                  notifyAction("Country/Region filter cleared.")
                }}
              >
                All countries/regions
              </DropdownMenuCheckboxItem>
              {countries.map((country) => (
                <DropdownMenuCheckboxItem
                  key={country}
                  className="w-full text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                  checked={countryFilter.includes(country)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setRecentCountryPicks((prev) => {
                        const next = bumpRecentPick(prev, country)
                        persistRecentFilterPicks(RECENT_COUNTRIES_KEY, next)
                        return next
                      })
                    }
                    setCountryFilter((prev) =>
                      checked ? [...prev, country] : prev.filter((v) => v !== country)
                    )
                    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                    notifyAction(
                      checked
                        ? `Country/Region filter applied: ${country}.`
                        : `Country/Region filter removed: ${country}.`
                    )
                  }}
                >
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2 pr-1">
                    <span className="min-w-0 truncate">{country}</span>
                    {recentCountryPicks.includes(country) ? (
                      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-cyan-300/90">
                        Recent
                      </span>
                    ) : null}
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {showStatusFilter ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 px-3 py-0 text-sm leading-none text-white hover:border-cyan-500/60 hover:bg-slate-700/60 md:h-9 md:w-[160px]"
                >
                  <span className="flex w-full min-w-0 items-center justify-center gap-2">
                    <Filter className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">
                      {statusFilter.length > 0
                        ? `${statusFilter.length} Status`
                        : "Filter by Status"}
                    </span>
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md">
                <DropdownMenuCheckboxItem
                  className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                  checked={statusFilter.length === 0}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={() => {
                    setStatusFilter([])
                    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                    notifyAction("Status filter cleared.")
                  }}
                >
                  All statuses
                </DropdownMenuCheckboxItem>
                {USE_CASE_STATUSES.map((status) => (
                  <DropdownMenuCheckboxItem
                    key={status}
                    className="w-full text-[#f5f5f5] capitalize focus:bg-slate-800 focus:text-white"
                    checked={statusFilter.includes(status)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(checked) => {
                      setStatusFilter((prev) =>
                        checked ? [...prev, status] : prev.filter((v) => v !== status)
                      )
                      setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                      notifyAction(
                        checked
                          ? `Status filter applied: ${status}.`
                          : `Status filter removed: ${status}.`
                      )
                    }}
                  >
                    {status}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          <Button
            variant="outline"
            className={`relative h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 px-3 py-0 text-sm leading-none text-white hover:border-cyan-500/60 hover:bg-slate-700/60 md:h-9 md:w-[150px] ${
              showAdvanced ? "border-cyan-500/60 bg-cyan-500/12" : ""
            } ${advancedFilterCount > 0 ? "pr-9" : ""}`}
            onClick={() => setShowAdvanced((prev) => !prev)}
          >
            <span className="flex w-full min-w-0 items-center justify-center gap-2">
              <Filter className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">Other Filters</span>
            </span>
            {advancedFilterCount > 0 ? (
              <span className="absolute right-2.5 top-1/2 inline-flex h-[18px] min-w-[18px] -translate-y-1/2 items-center justify-center rounded-full bg-cyan-400 px-1 text-xs font-bold text-slate-950">
                {advancedFilterCount}
              </span>
            ) : null}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-10 w-full rounded-full border-slate-700/50 bg-slate-800/60 px-3 py-0 text-sm leading-none text-white hover:border-cyan-500/60 hover:bg-slate-700/60 md:h-9 md:w-[150px]"
              >
                <span className="flex w-full min-w-0 items-center justify-center gap-2">
                  <Columns3 className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">Columns</span>
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md">
              {table
                .getAllLeafColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize text-[#f5f5f5] focus:bg-slate-800 focus:text-white"
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
                  >
                    {column.id.replaceAll("_", " ")}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Advanced Filters Panel */}
      {showAdvanced ? (
        <div className="w-full min-w-0 gap-2 rounded-xl border border-cyan-500/25 bg-slate-900/65 p-3 backdrop-blur-md max-md:grid max-md:grid-cols-1 max-md:[grid-template-columns:minmax(0,1fr)] md:flex md:flex-row md:flex-wrap md:items-center">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#8a8a8a]">
            <MapPin className="h-3 w-3" />
            City
          </div>
          <div className="min-w-0 w-full md:w-auto">
            <Select
              value={cityFilter || "all"}
              onValueChange={(value) => {
                setCityFilter(value === "all" ? "" : value)
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                notifyAction(value === "all" ? "City filter cleared." : `City filter applied: ${value}.`)
              }}
            >
              <SelectTrigger className="h-9 w-full rounded-full border-slate-700/50 bg-slate-800/60 text-white md:w-[180px]">
                <SelectValue placeholder="City" />
              </SelectTrigger>
              <SelectContent className="border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md">
                <SelectItem className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white" value="all">All cities</SelectItem>
                {cities.map((city) => (
                  <SelectItem className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white" key={city} value={city}>
                    {city}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#8a8a8a]">
            <Building2 className="h-3 w-3" />
            Organization
          </div>
          <div className="min-w-0 w-full md:w-auto">
            <Select
              value={orgFilter || "all"}
              onValueChange={(value) => {
                setOrgFilter(value === "all" ? "" : value)
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
                notifyAction(
                  value === "all" ? "Organization filter cleared." : `Organization filter applied: ${value}.`
                )
              }}
            >
              <SelectTrigger className="h-9 w-full rounded-full border-slate-700/50 bg-slate-800/60 text-white md:w-[200px]">
                <SelectValue placeholder="Organization" />
              </SelectTrigger>
              <SelectContent className="border-cyan-500/25 bg-slate-900/95 text-white backdrop-blur-md">
                <SelectItem className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white" value="all">All organizations</SelectItem>
                {organizations.map((org) => (
                  <SelectItem className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white" key={org} value={org}>
                    {org}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#8a8a8a]">
            <Calendar className="h-3 w-3" />
            After
          </div>
          <AdvancedFilterDateField
            value={dateAfter}
            emptyLabel="After date"
            onChange={(next) => {
              setDateAfter(next)
              setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              notifyAction(next ? `Start date set: ${next}.` : "Start date cleared.")
            }}
          />

          <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#8a8a8a]">
            <Calendar className="h-3 w-3" />
            Before
          </div>
          <AdvancedFilterDateField
            value={dateBefore}
            emptyLabel="Before date"
            onChange={(next) => {
              setDateBefore(next)
              setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              notifyAction(next ? `End date set: ${next}.` : "End date cleared.")
            }}
          />
        </div>
      ) : null}

      {/* Active Filter Tags */}
      {activeFilterCount > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {searchInput.trim() ? (
            <FilterChip
              label={`Search: "${searchInput.trim()}"`}
              onRemove={() => {
                setSearchInput("")
                setGlobalFilter("")
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {industryFilter.map((industry) => (
            <FilterChip
              key={`industry-${industry}`}
              label={`Industry: ${industry}`}
              onRemove={() => {
                setIndustryFilter((prev) => prev.filter((v) => v !== industry))
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ))}
          {countryFilter.map((country) => (
            <FilterChip
              key={`country-${country}`}
              label={`Country/Region: ${country}`}
              onRemove={() => {
                setCountryFilter((prev) => prev.filter((v) => v !== country))
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ))}
          {pendingOnly ? (
            <FilterChip
              label="To be validated"
              onRemove={() => {
                setPendingOnly(false)
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {statusFilter.map((status) => (
            <FilterChip
              key={`status-${status}`}
              label={`Status: ${status}`}
              onRemove={() => {
                setStatusFilter((prev) => prev.filter((v) => v !== status))
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ))}
          {cityFilter ? (
            <FilterChip
              label={`City: ${cityFilter}`}
              onRemove={() => {
                setCityFilter("")
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {orgFilter ? (
            <FilterChip
              label={`Organization: ${orgFilter}`}
              onRemove={() => {
                setOrgFilter("")
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {dateAfter ? (
            <FilterChip
              label={`After: ${dateAfter}`}
              onRemove={() => {
                setDateAfter("")
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {dateBefore ? (
            <FilterChip
              label={`Before: ${dateBefore}`}
              onRemove={() => {
                setDateBefore("")
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            />
          ) : null}
          {activeFilterCount > 1 ? (
            <button
              type="button"
              onClick={clearAllFilters}
              className="ml-1 text-xs text-cyan-300 hover:text-cyan-200 hover:underline"
            >
              Clear all
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-3">
        <div
          className="inline-flex h-10 w-full rounded-full border border-slate-700/50 bg-slate-800/60 p-0.5 sm:h-8 sm:w-auto"
          role="group"
          aria-label="Table row density"
        >
          <button
            type="button"
            onClick={() => setTableDensityPersist("compact")}
            className={cn(
              "min-h-9 min-w-0 flex-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors sm:min-h-0 sm:flex-none md:px-3 md:text-xs",
              tableDensity === "compact"
                ? "bg-cyan-500/25 text-cyan-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                : "text-[#9aa39e] hover:text-[#e8eeeb]"
            )}
          >
            Compact
          </button>
          <button
            type="button"
            onClick={() => setTableDensityPersist("comfortable")}
            className={cn(
              "min-h-9 min-w-0 flex-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors sm:min-h-0 sm:flex-none md:px-3 md:text-xs",
              tableDensity === "comfortable"
                ? "bg-cyan-500/25 text-cyan-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                : "text-[#9aa39e] hover:text-[#e8eeeb]"
            )}
          >
            Comfortable
          </button>
        </div>
        <p
          className="min-w-0 max-w-full break-words text-sm leading-snug text-[#b3b3b3] [overflow-wrap:anywhere] md:text-[13px]"
          role="status"
          aria-live="polite"
        >
          {activeQuerySummary}
          {filteredRowCount !== rows.length ? ` · ${insightStats.shareOfDataset}% of dataset` : ""}
        </p>
        <div
          className="inline-flex h-10 w-full rounded-full border border-slate-700/50 bg-slate-800/60 p-0.5 sm:h-8 sm:w-auto"
          role="group"
          aria-label="Validation status filter"
        >
          {showPendingOnly ? (
            <button
              type="button"
              aria-pressed={pendingOnly}
              onClick={() => {
                setPendingOnly((prev) => {
                  const next = !prev
                  notifyAction(
                    next
                      ? "To be validated filter applied."
                      : "To be validated filter cleared."
                  )
                  return next
                })
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
              className={cn(
                "min-h-9 min-w-0 flex-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors sm:min-h-0 sm:flex-none md:px-3 md:text-xs",
                pendingOnly
                  ? "bg-sky-300/20 text-sky-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                  : "text-[#9aa39e] hover:text-[#e8eeeb]"
              )}
            >
              To be validated
            </button>
          ) : null}
        </div>
      </div>

      {/* Data Table */}
      <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-[#2f2f2f] bg-[#181818] shadow-[0_8px_24px_-18px_rgba(30,215,96,0.6)] [-webkit-overflow-scrolling:touch]">
        <Table className="table-fixed [&_tbody_tr:hover]:bg-white/5 [&_td]:border-white/0 [&_th]:text-[#b3b3b3]" style={{ minWidth: `${table.getVisibleLeafColumns().reduce((sum, c) => sum + c.getSize(), 0)}px` }}>
          <TableHeader className="bg-[#0f0f0f]/80">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="border-[#2f2f2f] hover:bg-transparent">
                {headerGroup.headers.map((header, index) => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      index === 0 ? "relative pl-4" : "relative",
                      tableDensity === "compact"
                        ? "!h-auto min-h-9 py-1.5 align-top"
                        : "!h-auto min-h-10 py-2 align-top md:min-h-11 md:py-3"
                    )}
                    style={{ width: header.getSize() }}
                  >
                    {header.isPlaceholder ? null : (
                      <>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <div
                          onDoubleClick={() => header.column.resetSize()}
                          onMouseDown={header.getResizeHandler()}
                          onTouchStart={header.getResizeHandler()}
                          className="absolute top-0 right-0 h-full w-5 cursor-ew-resize select-none touch-none bg-transparent hover:bg-[#43cc93]/30 md:w-2"
                          aria-hidden="true"
                        />
                      </>
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className="[&_tr]:border-[#2f2f2f]">
            {displayRows.length ? (
              displayRows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(
                    "cursor-pointer active:bg-white/8",
                    row.original.status === "archived" && "bg-amber-950/20",
                  )}
                  onClick={() => openDetail(row.original)}
                >
                  {row.getVisibleCells().map((cell, index) => (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        index === 0 ? "pl-4 align-top whitespace-normal" : "align-top whitespace-normal",
                        tableDensity === "compact"
                          ? "!px-2.5 !py-2 md:!px-3"
                          : "!px-2.5 !py-2.5 md:!px-3.5 md:!py-4"
                      )}
                      style={{ width: cell.column.getSize() }}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={Math.max(table.getVisibleLeafColumns().length, 1)}
                  className="px-4 py-8 text-center"
                >
                  <div className="mx-auto max-w-xl space-y-2">
                    <p className="text-base font-medium text-[#e8eeeb]">{emptyStateCopy.title}</p>
                    <p className="text-sm text-[#8a8a8a]">{emptyStateCopy.description}</p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 border-cyan-500/30 bg-slate-900/55 text-xs text-[#d7dedb] hover:border-cyan-500/55 hover:bg-slate-800/60"
                        onClick={clearAllFilters}
                      >
                        Clear all filters
                      </Button>
                      <button
                        type="button"
                        onClick={() => applyExampleQuery("manufacturing ai")}
                        className="text-xs text-cyan-300 underline-offset-2 hover:text-cyan-200 hover:underline"
                      >
                        Try example: &quot;manufacturing ai&quot;
                      </button>
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <div className="flex flex-col gap-3 text-sm md:flex-row md:items-center md:justify-between">
        <p className="text-[#b3b3b3]">
          Showing {displayRows.length} / {table.getFilteredRowModel().rows.length} filtered rows
        </p>
        <div className="flex items-center gap-2">
          <Select
            value={String(pagination.pageSize)}
            onValueChange={(value) => {
              setPagination((prev) => ({ ...prev, pageSize: Number(value), pageIndex: 0 }))
              notifyAction(`Rows per page set to ${value}.`)
            }}
          >
            <SelectTrigger
              className="!h-10 w-[120px] border-white/15 bg-[#181818] !py-0 leading-none text-[#f5f5f5]"
            >
              <span className="text-[#f5f5f5]">{pagination.pageSize} / page</span>
            </SelectTrigger>
            <SelectContent className="border-white/15 bg-[#181818] text-[#f5f5f5]">
              {[20, 50, 100].map((size) => (
                <SelectItem className="text-[#f5f5f5] focus:bg-slate-800 focus:text-white" key={size} value={String(size)}>
                  {size} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex h-10 min-w-[92px] items-center rounded-md border border-white/15 bg-[#181818] px-2 text-sm font-medium tabular-nums text-[#f5f5f5]">
            <div className="mx-auto inline-flex w-[66px] items-center justify-center">
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={pageJumpInput}
                onChange={(e) => {
                  const next = e.target.value.replace(/\D/g, "")
                  setPageJumpInput(next)
                }}
                onBlur={commitPageJump}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    commitPageJump()
                  }
                }}
                className="h-full w-[28px] bg-transparent py-0 text-center text-sm leading-none font-medium text-[#f5f5f5] outline-none"
                aria-label="Current page number"
              />
              <span className="mx-1 text-[#9ba4a0]">/</span>
              <span className="min-w-[26px] text-center">{totalPages}</span>
            </div>
          </div>
          <Button
            variant="outline"
            className="h-10 min-w-[80px] border-white/15 bg-[#1a1a1a] text-[#f5f5f5] hover:border-[#43cc93]/60 hover:bg-[#1f1f1f]"
            onClick={() => {
              table.previousPage()
              notifyAction("Moved to previous page.")
            }}
            disabled={!table.getCanPreviousPage()}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            className="h-10 min-w-[80px] border-white/15 bg-[#1a1a1a] text-[#f5f5f5] hover:border-[#43cc93]/60 hover:bg-[#1f1f1f]"
            onClick={() => {
              table.nextPage()
              notifyAction("Moved to next page.")
            }}
            disabled={!table.getCanNextPage()}
          >
            Next
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-cyan-500/20 bg-slate-900/45 px-3 py-2.5 text-center text-xs leading-relaxed text-[#9ba4a0]">
        <span className="font-medium text-[#c9d2cd]">Data note:</span> This index includes publicly
        referenced AI use cases and organizations currently tracked by AI Atlas. Data is refreshed
        periodically, with the latest update at <span className="text-[#d7dedb]">{latestDataUpdateCet}</span>.
      </div>

      {/* Detail Modal — same module as blog deep-links (Index view, not Globe side panel) */}
      {activeDetail ? (
        <UseCaseIndexDetailModalPortal
          detail={activeDetail}
          relatedUseCases={activeDetailRelated}
          onRelatedUseCaseClick={openRelatedDetail}
          onBack={goBackInDetail}
          canGoBack={detailHistoryLen > 0}
          onClose={closeDetail}
          onStatusChange={enableStatusChange ? handleStatusChange : undefined}
          admin={enableStatusChange}
        />
      ) : null}

      <AtlasSiteFooter latestDataUpdateCet={latestDataUpdateCet} layout="inline" />
      <Toaster />
      </div>
    </div>
  )
}

function StatusSelectCell({
  id,
  value,
  onChanged,
}: {
  id: string
  value: string
  onChanged: (id: string, status: string) => void
}) {
  const [currentValue, setCurrentValue] = React.useState(value)
  const [isSaving, setIsSaving] = React.useState(false)
  const [prevValue, setPrevValue] = React.useState(value)
  if (prevValue !== value) {
    setPrevValue(value)
    setCurrentValue(value)
  }

  const handleChange = React.useCallback(
    async (next: string) => {
      if (next === currentValue) return
      const previous = currentValue
      setCurrentValue(next)
      setIsSaving(true)
      try {
        const res = await fetch(`/api/admin/use-cases/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
        }
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`)
        }
        toast({
          title: "Status updated",
          description: `Set to “${next}”.`,
        })
        onChanged(id, next)
      } catch (err) {
        setCurrentValue(previous)
        toast({
          title: "Failed to update status",
          description: err instanceof Error ? err.message : "Unknown error",
          variant: "destructive",
        })
      } finally {
        setIsSaving(false)
      }
    },
    [currentValue, id, onChanged],
  )

  return (
    <Select value={currentValue} onValueChange={handleChange} disabled={isSaving}>
      <SelectTrigger
        aria-label="Change status"
        className="h-8 w-[140px] border-white/15 bg-[#181818] text-[#f5f5f5]"
      >
        <SelectValue placeholder="—" />
      </SelectTrigger>
      <SelectContent className="border-white/15 bg-[#181818] text-[#f5f5f5]">
        {USE_CASE_STATUSES.map((s) => (
          <SelectItem
            key={s}
            value={s}
            className="text-[#f5f5f5] capitalize focus:bg-slate-800 focus:text-white"
          >
            {s}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 py-0.5 pr-1 pl-2.5 text-xs text-[#d0d0d0]">
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="ml-0.5 rounded-full p-0.5 text-[#8a8a8a] hover:bg-white/10 hover:text-white"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  )
}

function InsightMetric({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode
  label: string
  value: string
  detail: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-cyan-500/20 bg-slate-900/50 p-3 shadow-[0_8px_24px_-20px_rgba(34,211,238,0.65)]">
      <div className="mb-1.5 flex min-w-0 items-center gap-2 text-sm font-semibold uppercase text-[#9ba4a0]">
        <span className="text-cyan-300">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </div>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-[#f5f5f5]">{value}</span>
        <span className="min-w-0 truncate text-sm text-[#8a8a8a]">{detail}</span>
      </div>
    </div>
  )
}

function InsightRankList({
  icon,
  label,
  items,
  emptyLabel,
  onPick,
}: {
  icon: React.ReactNode
  label: string
  items: RankedInsight[]
  emptyLabel: string
  onPick: (label: string) => void
}) {
  return (
    <div className="min-w-0 rounded-lg border border-cyan-500/20 bg-slate-900/50 p-3 shadow-[0_8px_24px_-20px_rgba(34,211,238,0.65)]">
      <div className="mb-1.5 flex min-w-0 items-center gap-2 text-sm font-semibold uppercase text-[#9ba4a0]">
        <span className="text-cyan-300">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </div>
      {items.length > 0 ? (
        <div className="space-y-1.5">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onPick(item.label)}
              className="flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-sm text-[#d7dedb] hover:bg-white/[0.07] hover:text-white"
            >
              <span className="min-w-0 truncate">{item.label}</span>
              <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-xs tabular-nums text-[#9ba4a0]">
                {item.count.toLocaleString()}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="text-xs leading-snug text-[#8a8a8a]">{emptyLabel}</div>
      )}
    </div>
  )
}
