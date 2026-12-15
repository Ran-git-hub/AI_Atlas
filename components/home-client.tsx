"use client"

import { useState, useCallback, useEffect, useMemo, useRef } from "react"
import dynamic from "next/dynamic"
import { usePathname, useRouter } from "next/navigation"
import { SearchBar, type UnifiedSearchHit } from "@/components/search-bar"
import { CompanyDetailPanel } from "@/components/company-detail-panel"
import { UseCaseDetailPanel } from "@/components/use-case-detail-panel"
import { StatsBar } from "@/components/stats-bar"
import { StatsJumpPanel, type StatsJumpKind } from "@/components/stats-jump-panel"
import { InteractionTips } from "@/components/interaction-tips"
import { AtlasSiteFooter } from "@/components/atlas-site-footer"
import { ATLAS_SITE_TAGLINE } from "@/components/atlas-site-tagline"
import {
  companySearchHaystack,
  useCaseSearchHaystack,
  withSearchText,
} from "@/lib/search-match"
import { useCaseDisplayName, type CompanyWithCoords, type UseCaseWithCoords } from "@/lib/types"
import type { SearchIndex } from "@/lib/slim-rows"
import type { GlobeFlyTo } from "@/components/globe/globe-view"

// Fixed star positions to avoid hydration mismatch
const STAR_POSITIONS = [
  { left: 8.4, top: 12.3, opacity: 0.5, delay: 0.2, duration: 2.5 },
  { left: 23.1, top: 45.7, opacity: 0.7, delay: 1.1, duration: 3.2 },
  { left: 67.8, top: 8.9, opacity: 0.4, delay: 0.8, duration: 2.8 },
  { left: 91.2, top: 34.5, opacity: 0.6, delay: 1.5, duration: 2.3 },
  { left: 45.6, top: 78.2, opacity: 0.8, delay: 0.5, duration: 3.5 },
  { left: 12.9, top: 67.4, opacity: 0.5, delay: 2.1, duration: 2.6 },
  { left: 78.3, top: 23.1, opacity: 0.7, delay: 0.9, duration: 3.1 },
  { left: 34.7, top: 91.5, opacity: 0.4, delay: 1.7, duration: 2.4 },
  { left: 56.2, top: 56.8, opacity: 0.6, delay: 0.3, duration: 2.9 },
  { left: 89.5, top: 67.3, opacity: 0.8, delay: 1.3, duration: 3.3 },
  { left: 3.4, top: 89.1, opacity: 0.5, delay: 2.4, duration: 2.7 },
  { left: 67.1, top: 45.2, opacity: 0.7, delay: 0.6, duration: 3.0 },
  { left: 23.8, top: 12.9, opacity: 0.4, delay: 1.9, duration: 2.2 },
  { left: 78.9, top: 78.4, opacity: 0.6, delay: 0.1, duration: 3.4 },
  { left: 45.3, top: 34.6, opacity: 0.8, delay: 1.2, duration: 2.1 },
  { left: 12.1, top: 23.7, opacity: 0.5, delay: 2.6, duration: 2.8 },
  { left: 56.7, top: 89.3, opacity: 0.7, delay: 0.7, duration: 3.2 },
  { left: 34.2, top: 56.1, opacity: 0.4, delay: 1.4, duration: 2.5 },
  { left: 89.8, top: 12.6, opacity: 0.6, delay: 2.2, duration: 3.1 },
  { left: 1.9, top: 45.9, opacity: 0.8, delay: 0.4, duration: 2.3 },
  { left: 67.4, top: 67.8, opacity: 0.5, delay: 1.6, duration: 2.9 },
  { left: 23.5, top: 78.5, opacity: 0.7, delay: 2.8, duration: 3.3 },
  { left: 78.6, top: 34.2, opacity: 0.4, delay: 0.2, duration: 2.6 },
  { left: 45.9, top: 1.8, opacity: 0.6, delay: 1.8, duration: 3.0 },
  { left: 12.4, top: 91.2, opacity: 0.8, delay: 2.5, duration: 2.4 },
  { left: 91.7, top: 56.4, opacity: 0.5, delay: 0.9, duration: 2.7 },
  { left: 34.9, top: 23.3, opacity: 0.7, delay: 1.1, duration: 3.4 },
  { left: 56.4, top: 45.5, opacity: 0.4, delay: 2.3, duration: 2.2 },
  { left: 3.7, top: 34.8, opacity: 0.6, delay: 0.5, duration: 3.1 },
  { left: 78.2, top: 89.7, opacity: 0.8, delay: 1.7, duration: 2.8 },
  { left: 23.9, top: 56.6, opacity: 0.5, delay: 2.9, duration: 3.2 },
  { left: 67.6, top: 12.1, opacity: 0.7, delay: 0.3, duration: 2.5 },
  { left: 12.7, top: 78.9, opacity: 0.4, delay: 1.3, duration: 2.9 },
  { left: 89.1, top: 45.7, opacity: 0.6, delay: 2.1, duration: 3.3 },
  { left: 45.1, top: 67.2, opacity: 0.8, delay: 0.8, duration: 2.3 },
  { left: 34.4, top: 12.4, opacity: 0.5, delay: 1.5, duration: 3.0 },
  { left: 56.9, top: 34.9, opacity: 0.7, delay: 2.7, duration: 2.6 },
  { left: 1.2, top: 67.1, opacity: 0.4, delay: 0.1, duration: 3.4 },
  { left: 78.7, top: 56.5, opacity: 0.6, delay: 1.9, duration: 2.1 },
  { left: 23.2, top: 89.8, opacity: 0.8, delay: 2.4, duration: 2.7 },
  { left: 67.9, top: 78.1, opacity: 0.5, delay: 0.6, duration: 3.1 },
  { left: 12.3, top: 1.5, opacity: 0.7, delay: 1.2, duration: 2.4 },
  { left: 91.5, top: 23.6, opacity: 0.4, delay: 2.6, duration: 2.8 },
  { left: 45.7, top: 45.3, opacity: 0.6, delay: 0.4, duration: 3.2 },
  { left: 34.1, top: 67.7, opacity: 0.8, delay: 1.8, duration: 2.5 },
  { left: 56.3, top: 12.8, opacity: 0.5, delay: 2.2, duration: 2.9 },
  { left: 3.1, top: 56.2, opacity: 0.7, delay: 0.7, duration: 3.3 },
  { left: 78.4, top: 1.3, opacity: 0.4, delay: 1.4, duration: 2.2 },
  { left: 23.6, top: 34.4, opacity: 0.6, delay: 2.8, duration: 3.0 },
  { left: 67.2, top: 91.6, opacity: 0.8, delay: 0.2, duration: 2.6 },
]

// Dynamic import for Globe to avoid SSR issues
const GlobeView = dynamic(
  () => import("@/components/globe/globe-view").then((mod) => mod.GlobeView),
  { 
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-full border-2 border-cyan-500/30 border-t-cyan-500 animate-spin" />
          <p className="text-slate-400 text-sm">Loading Globe...</p>
        </div>
      </div>
    )
  }
)

interface HomeClientProps {
  companies: CompanyWithCoords[]
  useCases: UseCaseWithCoords[]
  /** Preformatted in Central European time (Europe/Berlin) on the server */
  latestDataUpdateCet: string
}

export function HomeClient({
  companies = [],
  useCases = [],
  latestDataUpdateCet,
}: HomeClientProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [selectedCompany, setSelectedCompany] = useState<CompanyWithCoords | null>(null)
  const [selectedUseCase, setSelectedUseCase] = useState<UseCaseWithCoords | null>(null)
  /** Company to restore when user backs out of use-case panel (only set from company → related use case). */
  const [useCaseReturnCompany, setUseCaseReturnCompany] = useState<CompanyWithCoords | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [flyTo, setFlyTo] = useState<GlobeFlyTo | null>(null)
  const [flyToNonce, setFlyToNonce] = useState(0)
  const [searchIncludeCompany, setSearchIncludeCompany] = useState(true)
  const [searchIncludeUseCase, setSearchIncludeUseCase] = useState(true)
  const [searchRecentOnly, setSearchRecentOnly] = useState(false)
  const [recentOnlyNow, setRecentOnlyNow] = useState(0)
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([])
  const [selectedCountries, setSelectedCountries] = useState<string[]>([])
  const [statsPanelOpen, setStatsPanelOpen] = useState(false)
  const [statsPanelKind, setStatsPanelKind] = useState<StatsJumpKind>("companies")

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchQuery.trim()), 280)
    return () => clearTimeout(t)
  }, [searchQuery])

  /**
   * The page ships rows without their description texts (see lib/slim-rows.ts).
   * They come from /api/search-index, a prerendered file the edge serves, when
   * someone focuses search, types, or opens an organization. The rows themselves
   * never change: search, the globe highlight and the panel read the texts by id.
   * A failed request, or one whose response hasn't started within 8 s or whose
   * body hasn't finished 30 s after that, is retried on the next of those after a
   * 15 s pause; the Retry links skip the pause. The body's limit is loose so a
   * slow phone still finishes it, but a stalled one doesn't hang forever.
   */
  const [searchIndex, setSearchIndex] = useState<SearchIndex | null>(null)
  const [searchIndexFailed, setSearchIndexFailed] = useState(false)
  const searchIndexStateRef = useRef<"idle" | "loading" | "loaded">("idle")
  const searchIndexFailedAtRef = useRef(0)
  const searchIndexControllerRef = useRef<AbortController | null>(null)
  const requestSearchIndex = useCallback((force = false) => {
    if (searchIndexStateRef.current !== "idle") return
    if (!force && Date.now() - searchIndexFailedAtRef.current < 15_000) return
    searchIndexStateRef.current = "loading"
    setSearchIndexFailed(false)
    const controller = new AbortController()
    searchIndexControllerRef.current = controller
    let timeout = setTimeout(() => controller.abort(), 8000)
    fetch("/api/search-index", { signal: controller.signal })
      .then((res) => {
        clearTimeout(timeout)
        timeout = setTimeout(() => controller.abort(), 30_000)
        if (!res.ok) throw new Error(`search index ${res.status}`)
        return res.json() as Promise<SearchIndex>
      })
      .then((index) => {
        clearTimeout(timeout)
        searchIndexStateRef.current = "loaded"
        setSearchIndex(index)
      })
      .catch(() => {
        clearTimeout(timeout)
        searchIndexStateRef.current = "idle"
        searchIndexFailedAtRef.current = Date.now()
        setSearchIndexFailed(true)
      })
  }, [])
  const retrySearchIndex = useCallback(() => requestSearchIndex(true), [requestSearchIndex])
  useEffect(() => () => searchIndexControllerRef.current?.abort(), [])
  const searchIndexPending = searchIndex === null && !searchIndexFailed
  useEffect(() => {
    if (selectedCompany) requestSearchIndex()
  }, [selectedCompany, requestSearchIndex])

  const panelCompany = useMemo(
    () => (selectedCompany ? withSearchText(selectedCompany, searchIndex?.companies) : null),
    [selectedCompany, searchIndex],
  )

  const safeCompanies = useMemo(() => companies || [], [companies])
  const safeUseCases = useMemo(() => useCases || [], [useCases])
  const panelUseCases = useMemo(
    () =>
      searchIndex
        ? safeUseCases.map((u) => withSearchText(u, searchIndex.useCases))
        : safeUseCases,
    [safeUseCases, searchIndex],
  )

  /**
   * `/?useCaseId=…` opens that case's panel.
   *
   * Read here rather than passed down from the page: awaiting searchParams on
   * the server made the whole route dynamic, and this ran in an effect after
   * hydration either way, so nothing about the timing changes. handleClosePanel
   * below already reads window.location.search the same way. Nothing navigates
   * client-side to a useCaseId URL - the only writer is the router.replace that
   * strips the parameter - so reading it once on mount is enough.
   */
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("useCaseId")?.trim()
    if (!raw) return
    const uc = (useCases || []).find((u) => String(u.id) === raw)
    if (!uc) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of window.location.search after hydration; initialising state from it during render would mismatch the server HTML
    setSelectedCompany(null)
    setUseCaseReturnCompany(null)
    setSelectedUseCase(uc)
    setFlyTo({ lat: uc.lat, lng: uc.lng })
    setFlyToNonce((n) => n + 1)
  }, [useCases])

  const industryOptions = useMemo(() => {
    return Array.from(
      safeCompanies.reduce((acc, c) => {
        const key = c.industry?.trim() || "Unknown"
        acc.set(key, (acc.get(key) ?? 0) + 1)
        return acc
      }, new Map<string, number>())
    )
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([industry, count]) => ({ industry, count }))
  }, [safeCompanies])
  const selectedIndustrySet = useMemo(
    () => new Set(selectedIndustries),
    [selectedIndustries]
  )
  const countryOptions = useMemo(() => {
    return Array.from(
      safeCompanies.reduce((acc, c) => {
        const key = c.headquarters_country?.trim() || "Unknown"
        acc.set(key, (acc.get(key) ?? 0) + 1)
        return acc
      }, new Map<string, number>())
    )
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([country, count]) => ({ country, count }))
  }, [safeCompanies])
  const selectedCountrySet = useMemo(
    () => new Set(selectedCountries),
    [selectedCountries]
  )

  const filteredCompanies = useMemo(() => {
    return safeCompanies.filter((c) => {
      const matchesIndustry =
        selectedIndustries.length === 0 ||
        selectedIndustrySet.has(c.industry?.trim() || "Unknown")
      const matchesCountry =
        selectedCountries.length === 0 ||
        selectedCountrySet.has(c.headquarters_country?.trim() || "Unknown")
      return matchesIndustry && matchesCountry
    })
  }, [
    safeCompanies,
    selectedIndustries,
    selectedIndustrySet,
    selectedCountries,
    selectedCountrySet,
  ])

  const filteredUseCases = useMemo(() => {
    if (selectedIndustries.length === 0 && selectedCountries.length === 0) {
      return safeUseCases
    }

    const companyIdSet = new Set(filteredCompanies.map((c) => String(c.id)))
    const normalize = (v: string | null | undefined) =>
      (v ?? "").trim().toLowerCase().replace(/\s+/g, " ")
    const companyNameSet = new Set(filteredCompanies.map((c) => normalize(c.name)))

    return safeUseCases.filter((u) => {
      const linkedById =
        u.company_id && companyIdSet.has(String(u.company_id).trim())
      const linkedByName =
        normalize(u.company_name ?? undefined) &&
        companyNameSet.has(normalize(u.company_name ?? undefined))
      return Boolean(linkedById || linkedByName)
    })
  }, [filteredCompanies, safeUseCases, selectedIndustries.length, selectedCountries.length])

  const displayUseCases = useMemo(() => {
    if (!searchRecentOnly) return filteredUseCases
    return filteredUseCases.filter((u) => {
      const ts = Date.parse(u.updated_at ?? u.created_at ?? "")
      return Number.isFinite(ts) && recentOnlyNow - ts <= 24 * 60 * 60 * 1000
    })
  }, [filteredUseCases, searchRecentOnly, recentOnlyNow])

  const handleIncludeRecent24hOnlyChange = useCallback((next: boolean) => {
    if (next) setRecentOnlyNow(Date.now())
    setSearchRecentOnly(next)
  }, [])

  const detailOpen = !!(selectedCompany || selectedUseCase)

  const handleCompanyClick = useCallback((company: CompanyWithCoords) => {
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
    setSelectedCompany(company)
  }, [])

  const handleUseCaseClick = useCallback((useCase: UseCaseWithCoords) => {
    setUseCaseReturnCompany(null)
    setSelectedCompany(null)
    setSelectedUseCase(useCase)
  }, [])

  const handleOpenUseCaseFromCompanyPanel = useCallback(
    (useCase: UseCaseWithCoords) => {
      if (!selectedCompany) return
      setUseCaseReturnCompany(selectedCompany)
      setSelectedCompany(null)
      setSelectedUseCase(useCase)
    },
    [selectedCompany]
  )

  const handleReturnToCompanyFromUseCasePanel = useCallback(() => {
    if (!useCaseReturnCompany) return
    setSelectedUseCase(null)
    setSelectedCompany(useCaseReturnCompany)
    setUseCaseReturnCompany(null)
  }, [useCaseReturnCompany])

  const handleClosePanel = useCallback(() => {
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
    // Drop ?useCaseId= so a refresh after closing doesn't reopen the panel.
    if (window.location.search.includes("useCaseId=")) {
      router.replace(pathname, { scroll: false })
    }
  }, [pathname, router])

  const handleSearchChange = useCallback(
    (value: string) => {
      requestSearchIndex()
      setSearchQuery(value)
    },
    [requestSearchIndex],
  )

  const handleClearSearch = useCallback(() => {
    setSearchQuery("")
    setDebouncedSearch("")
  }, [])

  const searchResults = useMemo(() => {
    if (!debouncedSearch) return []
    const q = debouncedSearch.toLowerCase()
    const hits: UnifiedSearchHit[] = []
    if (searchIncludeCompany) {
      for (const c of filteredCompanies) {
        if (companySearchHaystack(c, searchIndex?.companies[String(c.id)]).includes(q)) {
          hits.push({ type: "company", item: c })
        }
      }
    }
    if (searchIncludeUseCase) {
      for (const u of displayUseCases) {
        if (useCaseSearchHaystack(u, searchIndex?.useCases[String(u.id)]).includes(q)) {
          hits.push({ type: "use_case", item: u })
        }
      }
    }
    hits.sort((a, b) => {
      const la =
        a.type === "company" ? a.item.name : useCaseDisplayName(a.item)
      const lb =
        b.type === "company" ? b.item.name : useCaseDisplayName(b.item)
      return la.localeCompare(lb, undefined, { sensitivity: "base" })
    })
    return hits
  }, [
    debouncedSearch,
    filteredCompanies,
    displayUseCases,
    searchIndex,
    searchIncludeCompany,
    searchIncludeUseCase,
  ])

  // Until the index lands, a word found only in a description would read as a miss.
  const showSearchNoResults =
    debouncedSearch.length > 0 && searchResults.length === 0 && !searchIndexPending

  const handleSearchSelectHit = useCallback((hit: UnifiedSearchHit) => {
    if (hit.type === "company") {
      setSelectedUseCase(null)
      setUseCaseReturnCompany(null)
      setSelectedCompany(hit.item)
      setFlyTo({ lat: hit.item.lat, lng: hit.item.lng })
      setFlyToNonce((n) => n + 1)
    } else {
      setUseCaseReturnCompany(null)
      setSelectedCompany(null)
      setSelectedUseCase(hit.item)
      setFlyTo({ lat: hit.item.lat, lng: hit.item.lng })
      setFlyToNonce((n) => n + 1)
    }
  }, [])

  const totalCompanies = filteredCompanies.length
  const uniqueCountries = new Set(filteredCompanies.map(c => c.headquarters_country))
  const totalCountries = uniqueCountries.size
  const uniqueIndustries = new Set(filteredCompanies.map(c => c.industry))
  const totalIndustries = uniqueIndustries.size
  const showNoLinkedUseCaseHint =
    (selectedIndustries.length > 0 || selectedCountries.length > 0) &&
    filteredCompanies.length > 0 &&
    displayUseCases.length === 0

  const handleStatsClick = useCallback((kind: StatsJumpKind) => {
    setStatsPanelKind(kind)
    setStatsPanelOpen(true)
  }, [])

  const handleIndustryToggle = useCallback((industry: string) => {
    setSelectedIndustries((prev) => {
      const exists = prev.includes(industry)
      if (exists) {
        return prev.filter((item) => item !== industry)
      }
      return [...prev, industry]
    })
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
  }, [])

  const handleIndustrySelectAll = useCallback(() => {
    setSelectedIndustries([])
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
  }, [])

  const handleCountryToggle = useCallback((country: string) => {
    setSelectedCountries((prev) => {
      const exists = prev.includes(country)
      if (exists) {
        return prev.filter((item) => item !== country)
      }
      return [...prev, country]
    })
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
  }, [])

  const handleCountrySelectAll = useCallback(() => {
    setSelectedCountries([])
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
  }, [])

  const handlePanelCompanySelect = useCallback((company: CompanyWithCoords) => {
    setStatsPanelOpen(false)
    handleCompanyClick(company)
    setFlyTo({ lat: company.lat, lng: company.lng, altitude: 1.85 })
    setFlyToNonce((n) => n + 1)
  }, [handleCompanyClick])

  const handlePanelUseCaseSelect = useCallback((useCase: UseCaseWithCoords) => {
    setStatsPanelOpen(false)
    handleUseCaseClick(useCase)
    setFlyTo({ lat: useCase.lat, lng: useCase.lng, altitude: 1.85 })
    setFlyToNonce((n) => n + 1)
  }, [handleUseCaseClick])

  const handlePanelIndustryToggle = useCallback((industry: string) => {
    handleIndustryToggle(industry)
  }, [handleIndustryToggle])

  const handlePanelCountryToggle = useCallback((country: string) => {
    handleCountryToggle(country)
  }, [handleCountryToggle])

  const handleResetFilters = useCallback(() => {
    setSelectedIndustries([])
    setSelectedCountries([])
    setSearchRecentOnly(false)
    setSelectedCompany(null)
    setSelectedUseCase(null)
    setUseCaseReturnCompany(null)
    setStatsPanelOpen(false)
  }, [])

  return (
    <main className="relative w-full min-h-screen bg-[#020a18]">
      <h1 className="sr-only">AI Atlas - {ATLAS_SITE_TAGLINE}</h1>
      {/* Stars background */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {STAR_POSITIONS.map((star, i) => (
          <div
            key={i}
            className="absolute w-px h-px bg-white rounded-full animate-pulse"
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              opacity: star.opacity,
              animationDelay: `${star.delay}s`,
              animationDuration: `${star.duration}s`
            }}
          />
        ))}
      </div>

      {/* Search bar */}
      <SearchBar
        value={searchQuery}
        onChange={handleSearchChange}
        onFocus={() => requestSearchIndex()}
        onClear={handleClearSearch}
        results={searchResults}
        showNoResults={showSearchNoResults}
        resultsLoading={debouncedSearch.length > 0 && searchIndexPending}
        onRetrySearch={searchIndexFailed ? retrySearchIndex : undefined}
        onSelectHit={handleSearchSelectHit}
        includeCompany={searchIncludeCompany}
        includeUseCase={searchIncludeUseCase}
        includeRecent24hOnly={searchRecentOnly}
        onIncludeCompanyChange={setSearchIncludeCompany}
        onIncludeUseCaseChange={setSearchIncludeUseCase}
        onIncludeRecent24hOnlyChange={handleIncludeRecent24hOnlyChange}
        selectedIndustries={selectedIndustries}
        industryOptions={industryOptions}
        onIndustryToggle={handleIndustryToggle}
        onIndustrySelectAll={handleIndustrySelectAll}
        onResetFilters={handleResetFilters}
      />

      {/* 3D Globe — z-0 so search UI (higher z-index) always paints above marker glows */}
      <div className="absolute inset-0 z-0 overflow-hidden">
        <GlobeView
          companies={filteredCompanies}
          useCases={displayUseCases}
          onCompanyClick={handleCompanyClick}
          onUseCaseClick={handleUseCaseClick}
          isPanelOpen={detailOpen}
          highlightSearchQuery={debouncedSearch}
          searchTexts={searchIndex}
          searchScopeCompany={searchIncludeCompany}
          searchScopeUseCase={searchIncludeUseCase}
          flyTo={flyTo}
          flyToNonce={flyToNonce}
          selectedCompanyId={selectedCompany?.id ?? null}
          selectedUseCaseId={selectedUseCase?.id ?? null}
          selectionRevision={`${selectedCompany?.id ?? "none"}|${selectedUseCase?.id ?? "none"}|${debouncedSearch}|${searchIncludeCompany}|${searchIncludeUseCase}|${searchRecentOnly}|${detailOpen}`}
        />
      </div>

      {/* Interaction tips */}
      <InteractionTips />

      {/* Stats bar */}
      <StatsBar 
        totalCompanies={totalCompanies}
        totalCountries={totalCountries}
        totalIndustries={totalIndustries}
        totalUseCases={displayUseCases.length}
        onStatClick={handleStatsClick}
      />

      {showNoLinkedUseCaseHint && (
        <div className="fixed bottom-[calc(var(--globe-footer-height,124px)_+_8rem)] left-1/2 z-30 md:bottom-[calc(var(--globe-footer-height,52px)_+_3.5rem)] -translate-x-1/2 rounded-lg border border-amber-500/30 bg-slate-900/85 px-3 py-2 text-xs text-amber-200 backdrop-blur-md">
          No linked use cases found for this category filter.
        </div>
      )}

      <StatsJumpPanel
        open={statsPanelOpen}
        kind={statsPanelKind}
        companies={filteredCompanies}
        useCases={displayUseCases}
        industryOptions={industryOptions}
        countryOptions={countryOptions}
        selectedIndustries={selectedIndustries}
        selectedCountries={selectedCountries}
        onOpenChange={setStatsPanelOpen}
        onCompanySelect={handlePanelCompanySelect}
        onUseCaseSelect={handlePanelUseCaseSelect}
        onIndustryToggle={handlePanelIndustryToggle}
        onIndustrySelectAll={handleIndustrySelectAll}
        onCountryToggle={handlePanelCountryToggle}
        onCountrySelectAll={handleCountrySelectAll}
      />

      <AtlasSiteFooter latestDataUpdateCet={latestDataUpdateCet} layout="fixed" />

      {/* Company detail panel */}
      {panelCompany && (
        <CompanyDetailPanel
          company={panelCompany}
          descriptionPending={searchIndexPending}
          onRetryDescription={searchIndexFailed ? retrySearchIndex : undefined}
          useCases={panelUseCases}
          onClose={handleClosePanel}
          onRelatedUseCaseClick={handleOpenUseCaseFromCompanyPanel}
        />
      )}

      {selectedUseCase && (
        <UseCaseDetailPanel
          useCase={selectedUseCase}
          onClose={handleClosePanel}
          returnToCompany={useCaseReturnCompany}
          onReturnToCompany={handleReturnToCompanyFromUseCasePanel}
        />
      )}

      {/* Overlay when panel is open */}
      {detailOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-[var(--app-top-bar-height)] z-[35] bg-black/30 backdrop-blur-sm md:hidden"
          onClick={handleClosePanel}
        />
      )}
    </main>
  )
}
