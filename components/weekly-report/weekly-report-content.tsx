import { OpenUseCaseDetailButton } from "@/components/blog/open-use-case-detail-button"
import type { WeeklyReportContent } from "@/lib/types-weekly-report"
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

export function WeeklyReportContentRenderer({
  content,
  relatedCaseIds,
}: {
  content: WeeklyReportContent
  relatedCaseIds: string[]
}) {
  const hasRelated = relatedCaseIds.length > 0

  return (
    <div className="space-y-6">

      {/* Overview Stats */}
      <section>
        <WeeklyReportStats overview={content.overview} />
      </section>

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
