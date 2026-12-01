import { Award, Link2, Newspaper } from "lucide-react"
import { OpenUseCaseDetailButton } from "@/components/blog/open-use-case-detail-button"
import type { WeeklyReportCaseRef, WeeklyReportContent } from "@/lib/types-weekly-report"
import { formatAtlasDate } from "@/lib/format-date"
import { cn } from "@/lib/utils"
import { WeeklyReportStats } from "./weekly-report-stats"
import { WeeklyReportHighlightCard } from "./weekly-report-highlight"

/** Matches `/use-cases` table chrome (use-cases-table.tsx). */
const INDEX_TABLE_BORDER = "#2f2f2f"
const INDEX_TABLE_SURFACE = "#181818"
const INDEX_USE_CASE_GREEN = "#43cc93"
/** Tailwind `cyan-400` — matches trend titles and weekly report cyan accents. */
const TRENDS_CYAN = "#22d3ee"

function WeeklyReportIndexPanel({
  children,
  glow = "green",
}: {
  children: React.ReactNode
  /** Outer shadow tint: green for Index use-case theme, cyan for Trends. */
  glow?: "green" | "cyan"
}) {
  return (
    <section
      className={cn(
        "rounded-xl border p-4",
        glow === "cyan"
          ? "shadow-[0_8px_24px_-18px_rgba(34,211,238,0.55)]"
          : "shadow-[0_8px_24px_-18px_rgba(30,215,96,0.6)]",
      )}
      style={{
        borderColor: INDEX_TABLE_BORDER,
        backgroundColor: INDEX_TABLE_SURFACE,
      }}
    >
      {children}
    </section>
  )
}

function SectionHeader({
  title,
  icon,
  titleClassName,
  iconClassName,
  titleStyle,
  iconWrapperStyle,
}: {
  title: string
  icon: React.ReactNode
  /** Override default heading color (default: light gray). */
  titleClassName?: string
  /** When set, replaces default cyan icon color entirely (avoids tw-merge losing to cyan). */
  iconClassName?: string
  /** Inline color wins over any Tailwind/global `h2` rules (fixes “refreshed, no change”). */
  titleStyle?: React.CSSProperties
  iconWrapperStyle?: React.CSSProperties
}) {
  return (
    <div className={"mb-3 flex items-center gap-2"}>
      <div
        className={
          iconClassName !== undefined
            ? cn(iconClassName)
            : "text-cyan-400"
        }
        style={iconWrapperStyle}
      >
        {icon}
      </div>
      <h2
        className={cn(
          "font-semibold",
          "text-lg",
          titleClassName ?? "text-[#f5f5f5]",
        )}
        style={titleStyle}
      >
        {title}
      </h2>
    </div>
  )
}

const CHIP_STYLE: React.CSSProperties = {
  borderColor: "rgba(255,255,255,0.08)",
  backgroundColor: "rgba(255,255,255,0.04)",
  color: "#f5f5f5",
}

const CASE_TITLE_STYLE: React.CSSProperties = {
  color: INDEX_USE_CASE_GREEN,
  textDecoration: "underline",
  textDecorationColor: "rgba(67, 204, 147, 0.35)",
  textUnderlineOffset: "3px",
}

function CaseRefList({ heading, items }: { heading: string; items: WeeklyReportCaseRef[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">{heading}</h3>
      <ul className="grid gap-1.5 md:grid-cols-2">
        {items.map((c) => (
          <li key={c.id} className="rounded-lg border border-slate-800 bg-[#121212] px-3 py-2">
            <OpenUseCaseDetailButton
              variant="title"
              useCaseId={c.id}
              linkText={c.title}
              style={CASE_TITLE_STYLE}
              className="block w-full min-w-0 cursor-pointer overflow-hidden text-left text-base font-medium leading-snug [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] hover:opacity-90"
            />
            {c.country ? <p className="mt-0.5 text-xs text-slate-400">{c.country}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function WeeklyReportContentRenderer({
  content,
  relatedCaseIds,
}: {
  content: WeeklyReportContent
  relatedCaseIds: string[]
}) {
  const hasRelated = relatedCaseIds.length > 0
  const { pick, dataContext, relatedNews } = content
  const hasDataContext =
    dataContext.sameCompanyUCs.length > 0 ||
    dataContext.sameIndustryUCs.length > 0 ||
    dataContext.multiDeploymentPattern.length > 0

  return (
    <div className="space-y-6">

      {/* Overview Stats */}
      <section>
        <WeeklyReportStats overview={content.overview} />
      </section>

      {pick && (
        <WeeklyReportIndexPanel>
          <SectionHeader
            title="Pick of the Week"
            titleClassName="text-[#43cc93]"
            iconClassName="text-[#43cc93]"
            titleStyle={{ color: INDEX_USE_CASE_GREEN }}
            iconWrapperStyle={{ color: INDEX_USE_CASE_GREEN }}
            icon={<Award className="h-4 w-4 shrink-0" aria-hidden />}
          />
          <OpenUseCaseDetailButton
            variant="title"
            useCaseId={pick.id}
            linkText={pick.title}
            style={CASE_TITLE_STYLE}
            className="block w-full min-w-0 cursor-pointer text-left text-xl font-semibold leading-snug hover:opacity-90"
          />
          {[pick.company, pick.country, pick.industry].some(Boolean) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[pick.company, pick.country, pick.industry].filter(Boolean).map((v) => (
                <span key={v} className="rounded border px-2 py-0.5 text-xs" style={CHIP_STYLE}>
                  {v}
                </span>
              ))}
            </div>
          )}
          {pick.editorial && (
            <div className="mt-4 space-y-3">
              {pick.editorial
                .split(/\n+/)
                .map((para) => para.trim())
                .filter(Boolean)
                .map((para, i) => (
                  <p key={i} className="text-base leading-relaxed text-slate-300">
                    {para}
                  </p>
                ))}
            </div>
          )}
        </WeeklyReportIndexPanel>
      )}

      {/* Highlights — Index `/use-cases` table theme */}
      {content.highlights && content.highlights.length > 0 && (
        <WeeklyReportIndexPanel>
          <SectionHeader
            title="Use Case Highlights"
            titleClassName="text-[#43cc93]"
            iconClassName="text-[#43cc93]"
            titleStyle={{ color: INDEX_USE_CASE_GREEN }}
            iconWrapperStyle={{ color: INDEX_USE_CASE_GREEN }}
            icon={
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
              </svg>
            }
          />
          <div className="grid gap-2 md:grid-cols-2">
            {content.highlights.map((h) => (
              <WeeklyReportHighlightCard key={h.id} highlight={h} />
            ))}
          </div>
        </WeeklyReportIndexPanel>
      )}

      {/* Trends — Index panel chrome + cyan glow (matches trend titles) */}
      {content.trends && content.trends.length > 0 && (
        <WeeklyReportIndexPanel glow="cyan">
          <SectionHeader
            title="Trends"
            titleClassName="text-cyan-400"
            iconClassName="text-cyan-400"
            titleStyle={{ color: TRENDS_CYAN }}
            iconWrapperStyle={{ color: TRENDS_CYAN }}
            icon={
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            }
          />
          <div className="space-y-1.5">
            {content.trends.map((t, i) => (
              <div key={i} className="rounded-lg border border-slate-800 bg-[#1a1a1a] px-3 py-2">
                <h4 className="mb-1 text-lg font-medium text-cyan-400">{t.title}</h4>
                <p className="text-base leading-relaxed text-slate-300">{t.description}</p>
              </div>
            ))}
          </div>
        </WeeklyReportIndexPanel>
      )}

      {hasDataContext && (
        <WeeklyReportIndexPanel>
          <SectionHeader title="Data Context" icon={<Link2 className="h-4 w-4 shrink-0" aria-hidden />} />
          <div className="space-y-4">
            <CaseRefList
              heading={pick?.company ? `More from ${pick.company}` : "Same organization"}
              items={dataContext.sameCompanyUCs}
            />
            <CaseRefList
              heading={pick?.industry ? `More in ${pick.industry}` : "Same industry"}
              items={dataContext.sameIndustryUCs}
            />
            {dataContext.multiDeploymentPattern.length > 0 && (
              <div>
                <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Organizations with 3+ use cases in the last 90 days
                </h3>
                <ul className="flex flex-wrap gap-1.5">
                  {dataContext.multiDeploymentPattern.map((m) => (
                    <li key={m.companyName} className="rounded border px-2 py-0.5 text-xs" style={CHIP_STYLE}>
                      {m.companyName} · {m.publishedUCsLast90d}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </WeeklyReportIndexPanel>
      )}

      {relatedNews.length > 0 && (
        <WeeklyReportIndexPanel glow="cyan">
          <SectionHeader
            title="Related News"
            titleClassName="text-cyan-400"
            iconClassName="text-cyan-400"
            titleStyle={{ color: TRENDS_CYAN }}
            iconWrapperStyle={{ color: TRENDS_CYAN }}
            icon={<Newspaper className="h-4 w-4 shrink-0" aria-hidden />}
          />
          <ul className="space-y-1.5">
            {relatedNews.map((n) => (
              <li key={n.id || n.url} className="rounded-lg border border-slate-800 bg-[#1a1a1a] px-3 py-2">
                <a
                  href={n.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base font-medium leading-snug text-cyan-400 underline decoration-cyan-400/35 underline-offset-[3px] hover:opacity-90"
                >
                  {n.title}
                </a>
                {(n.sourceName || n.publishedAt) && (
                  <p className="mt-0.5 text-xs text-slate-400">
                    {[n.sourceName, formatAtlasDate(n.publishedAt)].filter(Boolean).join(" · ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </WeeklyReportIndexPanel>
      )}

      {hasRelated && (
        <WeeklyReportIndexPanel>
          <SectionHeader
            title="Related Use Cases"
            icon={
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
                />
              </svg>
            }
          />
          <div className="flex flex-wrap gap-1.5">
            {relatedCaseIds.slice(0, 20).map((id) => (
              <OpenUseCaseDetailButton
                key={id}
                useCaseId={id}
                className="rounded-lg border border-slate-600/35 bg-[#32333e] px-2.5 py-1 text-xs text-cyan-400/95 transition-colors hover:border-cyan-500/40"
              >
                {id.slice(0, 8)}…
              </OpenUseCaseDetailButton>
            ))}
            {relatedCaseIds.length > 20 && (
              <span className="px-2 py-1 text-xs text-slate-400">+{relatedCaseIds.length - 20} more</span>
            )}
          </div>
        </WeeklyReportIndexPanel>
      )}

    </div>
  )
}
