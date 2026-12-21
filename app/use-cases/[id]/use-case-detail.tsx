import Image from "next/image"
import Link from "next/link"
import { ArrowLeft, ExternalLink } from "lucide-react"
import type { RelatedCard } from "@/lib/data"
import type { UseCaseCatalogRow } from "@/lib/types"
import { isUseCasePendingValidation, useCaseDisplayName } from "@/lib/types"
import { slugifyTaxonomyValue } from "@/lib/data-industries"
import { AtlasAppTopRow } from "@/components/atlas-app-top-row"
import { AtlasSiteFooter } from "@/components/atlas-site-footer"
import { ShareRow } from "@/components/share-row"
import { absoluteUrl } from "@/lib/site-url"
import {
  breadcrumbSchema,
  jsonLdProps,
  useCaseArticleSchema,
} from "@/lib/structured-data"
import { USE_CASE_PANEL_ACCENT } from "@/lib/use-case-panel-accent"
import { cn } from "@/lib/utils"

import { formatAtlasDate } from "@/lib/format-date"
import { StatusBadge } from "@/components/status-badge"
import { RecentBadge } from "@/components/recent-badge"

const ACCENT = USE_CASE_PANEL_ACCENT

const detailShellPad =
  "mx-auto max-w-7xl p-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"

/** content is the page body; URL is the View source button. */
const DETAIL_OMITTED_KEYS = new Set(["content", "url", "title"])

function formatDetailDate(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ""
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return trimmed
  return formatAtlasDate(date)
}

function primaryExternalUrl(row: UseCaseCatalogRow): string | null {
  for (const v of [row.reference_url, row.url, row.website_url]) {
    const t = v?.trim()
    if (t && /^https?:\/\//i.test(t)) return t
  }
  return null
}

function subtitleForHero(row: UseCaseCatalogRow): string {
  const d = row.description?.trim()
  if (d) {
    const oneLine = d.split(/\n+/)[0]?.trim()
    if (oneLine && oneLine.length > 180) return `${oneLine.slice(0, 177)}…`
    if (oneLine) return oneLine
  }
  const parts = [row.industry?.trim(), row.sector?.trim()].filter(Boolean)
  if (parts.length) return parts.join(" · ")
  return "Documented AI use case in the AI Atlas catalog."
}

function formatCardDate(value: string | null | undefined): string {
  if (!value) return "Unknown date"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Unknown date"
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function RelatedUseCaseCard({ card: row }: { card: RelatedCard }) {
  const title = useCaseDisplayName(row)
  const isPending = isUseCasePendingValidation(row)
  const meta = [
    row.company_name?.trim(),
    row.industry?.trim(),
    row.country?.trim(),
  ].filter(Boolean)
  const date = formatCardDate(row.updated_at || row.created_at)

  return (
    <Link
      href={`/use-cases/${encodeURIComponent(row.id)}`}
      className="group block rounded-lg border border-slate-800 bg-[#121212] p-3 transition-colors hover:border-slate-700 hover:bg-slate-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35"
    >
      <h3
        className="line-clamp-3 text-sm font-semibold leading-snug text-[#f5f5f5] transition-colors group-hover:text-[#7ee2b5]"
      >
        {title}
      </h3>
      {isPending ? (
        <StatusBadge kind="pending" className="mt-2" />
      ) : null}
      {meta.length > 0 ? (
        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-400">
          {meta.join(" · ")}
        </p>
      ) : null}
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{date}</p>
    </Link>
  )
}

/** The case page body, shared by the public page and the admin preview. */
export function UseCaseDetail({
  row,
  related: relatedUseCases,
  hasIndustryHub,
  hasCountryHub,
}: {
  row: UseCaseCatalogRow
  related: RelatedCard[]
  hasIndustryHub: boolean
  hasCountryHub: boolean
}) {
  const title = useCaseDisplayName(row)
  const subtitle = subtitleForHero(row)
  const ctaUrl = primaryExternalUrl(row)
  const isPending = isUseCasePendingValidation(row)
  const heroImage = row.image_url?.trim()
  const canonicalPath = absoluteUrl(`/use-cases/${encodeURIComponent(row.id)}`)
  // The caller decides whether the hub pages exist (see hasIndustryHub and
  // hasCountryHub): an unguarded link for a pending case would point at a 404.
  const industryName = row.industry?.trim() ?? ""
  const industrySlug = industryName ? slugifyTaxonomyValue(industryName) : ""
  const countryName = row.country?.trim() ?? ""
  const countrySlug = countryName ? slugifyTaxonomyValue(countryName) : ""
  // subtitleForHero truncates for the hero; an email should carry the whole
  // sentence rather than a trailing ellipsis.
  const shareDescription = row.description?.trim().split(/\n+/)[0]?.trim() || null
  const shareMeta = [
    row.company_name?.trim(),
    row.industry?.trim(),
    [row.city?.trim(), row.country?.trim()].filter(Boolean).join(", "),
  ]
    .filter(Boolean)
    .join(" · ")
  // The write-up itself, lifted out of fieldEntries so it reads as the page
  // body rather than a row in a database dump.
  const articleBody =
    (row.fieldEntries ?? [])
      .find((entry) => entry.key.toLowerCase() === "content")
      ?.value.trim() || null

  // Everything else worth showing. content is the body above and URL is the
  // View source button, so both would only repeat themselves here.
  const detailEntries = (row.fieldEntries ?? [])
    .filter((entry) => !DETAIL_OMITTED_KEYS.has(entry.key.toLowerCase()))
    .map((entry) => ({
      ...entry,
      value: entry.key.toLowerCase() === "created_at"
        ? formatDetailDate(entry.value)
        : entry.value.trim(),
    }))
    .filter((entry) => entry.value)

  const structuredData = [
    useCaseArticleSchema({
      id: row.id,
      title,
      description: shareDescription,
      companyName: row.company_name,
      industry: row.industry,
      country: row.country,
      createdAt: row.created_at,
      sourceUrl: ctaUrl,
    }),
    breadcrumbSchema([
      { name: "AI Atlas", path: "/" },
      { name: "Use cases", path: "/use-cases" },
      { name: title, path: `/use-cases/${encodeURIComponent(row.id)}` },
    ]),
  ]

  return (
    <main
      className="dark min-h-dvh bg-[#121212] text-[#f5f5f5]"
      style={{ colorScheme: "dark" }}
    >
      {structuredData.map((schema, index) => (
        <script key={index} {...jsonLdProps(schema)} />
      ))}
      <div className="border-b border-slate-800 bg-[#121212]">
        <div className={detailShellPad}>
          <AtlasAppTopRow activeView="use-cases" />
          <div className="mt-4 w-full min-w-0 border-t border-slate-800/80 pt-5">
            <Link
              href="/use-cases"
              className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-slate-400 transition-colors hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />
              Use cases
            </Link>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p
                className="text-sm font-medium uppercase tracking-wide"
                style={{ color: ACCENT }}
              >
                AI Use Case
              </p>
              <RecentBadge timestamp={row.updated_at ?? row.created_at ?? null} />
              {isPending ? (
                <StatusBadge kind="pending" />
              ) : null}
            </div>
            <h1 className="mt-3 max-w-4xl text-balance text-3xl font-bold leading-tight text-[#f5f5f5] md:text-4xl">
              {title}
            </h1>
            <p className="mt-4 max-w-3xl text-pretty text-base leading-relaxed text-slate-400">
              {subtitle}
            </p>
            {hasIndustryHub || hasCountryHub ? (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                {hasIndustryHub ? (
                  <span className="flex items-center gap-2">
                    <span className="text-slate-500">Industry</span>
                    <Link
                      href={`/industries/${industrySlug}`}
                      className="inline-flex items-center rounded-full border border-slate-700 bg-[#1a1a1a] px-3 py-1 font-medium text-slate-200 transition-colors hover:border-[#43cc93]/60 hover:text-[#43cc93] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35"
                    >
                      {industryName}
                    </Link>
                  </span>
                ) : null}
                {hasCountryHub ? (
                  <span className="flex items-center gap-2">
                    <span className="text-slate-500">Country/Region</span>
                    <Link
                      href={`/countries/${countrySlug}`}
                      className="inline-flex items-center rounded-full border border-slate-700 bg-[#1a1a1a] px-3 py-1 font-medium text-slate-200 transition-colors hover:border-[#43cc93]/60 hover:text-[#43cc93] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35"
                    >
                      {countryName}
                    </Link>
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {ctaUrl ? (
                <a
                  href={ctaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-[#04160e] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/45"
                  style={{ backgroundColor: ACCENT }}
                >
                  View source
                  <ExternalLink className="h-4 w-4" aria-hidden />
                </a>
              ) : null}
              <Link
                href="/use-cases"
                className="inline-flex items-center rounded-full border border-slate-700 bg-[#1a1a1a] px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35"
              >
                Browse catalog
              </Link>
            </div>
            <div className="mt-5 border-t border-slate-800/80 pt-4">
              <ShareRow
                url={canonicalPath}
                title={title}
                description={shareDescription}
                meta={shareMeta}
                emailSubject={`AI Atlas: ${title}`}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-6 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]">
        {heroImage ? (
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#1a1a1a]">
            <div className="relative aspect-[16/9] w-full">
              <Image
                src={heroImage}
                alt=""
                fill
                className="object-contain p-4 md:p-8"
                sizes="(max-width: 1280px) 100vw, 1280px"
                priority
              />
            </div>
          </div>
        ) : null}

        <section
          className={cn(
            "grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start",
            heroImage ? "mt-8" : undefined,
          )}
        >
          <div className="min-w-0">
            {articleBody ? (
              <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.8] text-slate-200">
                {articleBody}
              </div>
            ) : null}

            {detailEntries.length > 0 ? (
              <div className="mt-10 border-t border-slate-800 pt-6">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                  Details
                </h2>
                <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                  {detailEntries.map(({ key, label, value }) => (
                    <div key={key}>
                      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                        {label}
                      </dt>
                      <dd className="mt-1 break-words text-sm leading-relaxed text-slate-200">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </div>

          <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]">
            <div className="rounded-xl border border-slate-800 bg-[#1a1a1a] p-4">
              <h2 className="text-base font-semibold text-[#f5f5f5]">
                Related use cases
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Similar use cases from the catalog.
              </p>

              {relatedUseCases.length > 0 ? (
                <div className="mt-4 space-y-2.5">
                  {relatedUseCases.map((card) => (
                    <RelatedUseCaseCard key={card.id} card={card} />
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-xs leading-relaxed text-slate-500">
                  No related use cases found yet.
                </p>
              )}
            </div>
          </aside>
        </section>

        <section className="mt-8 flex flex-col items-start gap-4 rounded-xl border border-slate-800 bg-[#1a1a1a] px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-relaxed text-slate-300">
            Continue exploring AI use cases in the catalog.
          </p>
          <Link
            href="/use-cases"
            className="inline-flex shrink-0 items-center rounded-full px-4 py-2 text-sm font-semibold text-[#04160e] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/45"
            style={{ backgroundColor: ACCENT }}
          >
            Back to use cases
          </Link>
        </section>
      </div>

      <div className="mx-auto mt-8 max-w-7xl px-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]">
        <AtlasSiteFooter layout="inline" />
      </div>
    </main>
  )
}
