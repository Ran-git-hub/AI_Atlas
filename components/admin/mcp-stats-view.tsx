import Link from "next/link"
import { ChevronDown } from "lucide-react"
import type { McpStats } from "@/lib/data-mcp-stats"
import { cn } from "@/lib/utils"

const TOP_N = 10

const regionNames = new Intl.DisplayNames(["en"], { type: "region" })

function countryName(code: string | null): string {
  if (!code || code === "unknown") return "Unknown"
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

function formatDay(day: string, withYear = false): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  })
}

function formatTime(at: string): string {
  const d = new Date(at)
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" })}`
}

const n = (value: number) => value.toLocaleString("en-US")

function ShareList({
  rows,
  total: fullTotal,
  distinct,
}: {
  rows: Array<{ key: string; label: string; count: number }>
  total?: number
  distinct?: number
}) {
  const total = fullTotal ?? rows.reduce((sum, r) => sum + r.count, 0)
  return (
    <div className="group/more">
      <ul className="space-y-2.5">
        {rows.map((r, i) => {
          const share = total ? (r.count / total) * 100 : 0
          return (
            <li
              key={r.key}
              className={cn(
                "grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,12rem)_1fr_auto]",
                i >= TOP_N && "hidden group-has-[details[open]]/more:grid",
              )}
            >
              <span className="truncate text-[#d4d4d4]" title={r.label}>{r.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-[#2a2a2a]">
                <span className="block h-full rounded-full bg-[#43cc93]/70" style={{ width: `${share}%` }} />
              </span>
              <span className="text-right tabular-nums text-[#b3b3b3]">
                {n(r.count)}
                <span className="ml-2 inline-block w-11 text-xs text-[#8a8a8a]">{share.toFixed(1)}%</span>
              </span>
            </li>
          )
        })}
      </ul>
      <ShowAll shown={rows.length} distinct={distinct ?? rows.length} />
    </div>
  )
}

function ShowAll({ shown, distinct }: { shown: number; distinct: number }) {
  if (shown <= TOP_N) return null
  return (
    <details className="mt-3 [&[open]>summary_svg]:rotate-180">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-[#43cc93] hover:underline [&::-webkit-details-marker]:hidden">
        {shown < distinct ? `Show top ${n(shown)} of ${n(distinct)}` : `Show all ${n(distinct)}`}
        <ChevronDown className="h-3.5 w-3.5 transition-transform" aria-hidden="true" />
      </summary>
    </details>
  )
}

const extraRow = (i: number) => (i >= TOP_N ? "hidden group-has-[details[open]]/more:table-row" : "")

function StatTile({
  label,
  value,
  limit,
  note,
  warn,
}: {
  label: string
  value: string
  limit?: string
  note: string
  warn?: boolean
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-[#1c1c1c] p-4",
        warn ? "border-amber-500/40" : "border-[#2f2f2f]",
      )}
    >
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8a8a]">
        {label}
      </p>
      <p className={cn("mt-2 text-3xl font-semibold tabular-nums", warn ? "text-amber-300" : "text-[#f5f5f5]")}>
        {value}
        {limit && <span className="ml-1 text-base font-normal text-[#8a8a8a]">/ {limit}</span>}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[#8a8a8a]">{note}</p>
    </div>
  )
}

function Section({
  title,
  meta,
  children,
}: {
  title: string
  meta?: string
  children: React.ReactNode
}) {
  return (
    <section className="min-w-0 rounded-xl border border-[#2f2f2f] bg-[#1c1c1c] p-4">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">{title}</h2>
        {meta && <p className="text-xs text-[#8a8a8a]">{meta}</p>}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ text }: { text: string }) => <p className="text-sm text-[#8a8a8a]">{text}</p>

const th = "whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8a8a]"
const td = "whitespace-nowrap px-2 py-1.5 text-xs text-[#d4d4d4]"

export function McpStatsView({ stats }: { stats: McpStats }) {
  const peak = Math.max(0, ...stats.daily.map((d) => d.calls))
  const maxDaily = Math.max(1, peak)
  const averaged = stats.daily.slice(0, -1)
  const dailyAverage = averaged.length
    ? Math.round(averaged.reduce((sum, d) => sum + d.calls, 0) / averaged.length)
    : null
  const quotaShare = stats.quotaLimit ? stats.quotaToday / stats.quotaLimit : 0
  const { statusCounts } = stats

  return (
    <div className="space-y-6">
      {stats.truncatedFrom && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
          Only the latest {n(stats.rowsRead)} rows were counted (from {formatDay(stats.truncatedFrom, true)}), so
          the 30-day numbers are too low. For the full count, use a SQL RPC.
        </p>
      )}

      <p className="text-xs leading-relaxed text-[#8a8a8a]">
        {stats.includeAll ? (
          <>Showing all calls, including your own. </>
        ) : (
          <>
            Excluded your own calls: {n(stats.excludedByNetwork)} from your current network,{" "}
            {n(stats.excludedByAgent)} with a ccx- user agent.{" "}
          </>
        )}
        <Link
          href={stats.includeAll ? "/admin/mcp" : "/admin/mcp?all=1"}
          className="text-[#43cc93] underline-offset-2 hover:underline"
        >
          {stats.includeAll ? "Exclude my calls" : "Include all calls"}
        </Link>
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Today's quota (UTC)"
          value={n(stats.quotaToday)}
          limit={n(stats.quotaLimit)}
          note="All rows today, including your own, as the quota counts them"
          warn={quotaShare > 0.8}
        />
        <StatTile
          label="Tool calls (30d)"
          value={n(stats.toolCalls)}
          note={`${n(statusCounts.ok)} ok · ${n(statusCounts.not_found)} not found · ${n(statusCounts.error)} error`}
        />
        <StatTile
          label="Callers (30d)"
          value={n(stats.callers)}
          note="Distinct callers that made a tool call. Hashes change monthly, so a caller across two months counts twice"
        />
        <StatTile
          label="Today's top caller"
          value={n(stats.topCaller?.count ?? 0)}
          limit={n(stats.callerLimit)}
          note={
            stats.topCaller
              ? `${stats.topCaller.hash.slice(0, 8)}${stats.topCaller.isYou ? " (you)" : ""} · all rows today, per-caller limit`
              : "No identified caller today"
          }
          warn={stats.topCaller ? stats.topCaller.count / stats.callerLimit > 0.8 : false}
        />
      </div>

      <Section
        title="Daily tool calls"
        meta={`Last 30 days · peak ${n(peak)}${dailyAverage ? ` · avg ${n(dailyAverage)}/day` : ""} · daily limit ${n(stats.quotaLimit)}`}
      >
        <div className="h-48 pt-8">
          <div className="relative flex h-full items-end gap-[2px] sm:gap-1">
            {dailyAverage !== null && dailyAverage > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 z-[5] border-t border-dashed border-[#f5f5f5]/45"
                style={{ bottom: `${(dailyAverage / maxDaily) * 100}%` }}
              >
                <span className="absolute bottom-full left-0 mb-0.5 rounded bg-[#1c1c1c]/90 px-1 text-xs text-[#b3b3b3]">
                  avg {n(dailyAverage)}
                </span>
              </div>
            )}
            {stats.daily.map((d, i) => {
              const height = Math.max(d.calls ? 2 : 0, (d.calls / maxDaily) * 100)
              const align =
                i < 4 ? "left-0" : i >= stats.daily.length - 4 ? "right-0" : "left-1/2 -translate-x-1/2"
              return (
                <div
                  key={d.day}
                  tabIndex={0}
                  aria-label={`${formatDay(d.day)}: ${n(d.calls)} tool calls`}
                  className="group relative flex h-full flex-1 flex-col justify-end outline-none"
                >
                  <span
                    className={cn(
                      "pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-[#2f2f2f] bg-[#0f0f0f] px-2 py-1 text-xs text-[#d4d4d4] opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus:opacity-100",
                      align,
                    )}
                    style={{ bottom: `calc(${height}% + 6px)` }}
                  >
                    {formatDay(d.day)} · <span className="font-semibold tabular-nums text-[#f5f5f5]">{n(d.calls)}</span>
                  </span>
                  <div
                    className="rounded-t-sm bg-[#43cc93]/70 transition-colors group-hover:bg-[#43cc93] group-focus:bg-[#43cc93]"
                    style={{ height: `${height}%` }}
                  />
                </div>
              )
            })}
          </div>
        </div>
        <div className="mt-2 flex justify-between text-xs text-[#8a8a8a]">
          <span>{stats.daily[0] ? formatDay(stats.daily[0].day) : ""}</span>
          <span>Today</span>
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Tools" meta="Last 30 days · tool calls">
          {stats.tools.length === 0 ? (
            <Empty text="No tool calls in the last 30 days." />
          ) : (
            <ShareList rows={stats.tools} />
          )}
        </Section>
        <Section title="Clients" meta={`Last 30 days · connections (initialize) · top ${Math.min(TOP_N, stats.clients.length)} of ${stats.clientsDistinct}`}>
          {stats.clients.length === 0 ? (
            <Empty text="No connections in the last 30 days." />
          ) : (
            <ShareList rows={stats.clients} total={stats.clientsTotal} distinct={stats.clientsDistinct} />
          )}
        </Section>
      </div>

      <Section title="Countries" meta={`Last 30 days · tool calls · top ${Math.min(TOP_N, stats.countries.length)} of ${stats.countriesDistinct}`}>
        {stats.countries.length === 0 ? (
          <Empty text="No tool calls in the last 30 days." />
        ) : (
          <ShareList rows={stats.countries.map((c) => ({ ...c, label: countryName(c.key) }))} total={stats.countriesTotal} distinct={stats.countriesDistinct} />
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Top queries" meta={`Last 30 days · top ${Math.min(TOP_N, stats.topQueries.length)} of ${stats.queriesDistinct}`}>
          {stats.topQueries.length === 0 ? (
            <Empty text="No searches in the last 30 days." />
          ) : (
            <div className="group/more">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Query</th>
                      <th className={th}>Tool</th>
                      <th className={cn(th, "text-right")}>Calls</th>
                      <th className={cn(th, "text-right")}>Avg results</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.topQueries.map((q, i) => (
                      <tr key={`${q.tool}-${q.text}`} className={cn("border-t border-[#2f2f2f]", extraRow(i))}>
                        <td className={cn(td, "max-w-[16rem] truncate")} title={q.text}>{q.text}</td>
                        <td className={td}>{q.tool}</td>
                        <td className={cn(td, "text-right tabular-nums")}>{n(q.count)}</td>
                        <td className={cn(td, "text-right tabular-nums")}>
                          {q.avgResults === null ? "–" : q.avgResults.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ShowAll shown={stats.topQueries.length} distinct={stats.queriesDistinct} />
            </div>
          )}
        </Section>
        <Section title="Zero results & errors" meta={`Last 30 days · top ${Math.min(TOP_N, stats.problems.length)} of ${stats.problemsDistinct}`}>
          {stats.problems.length === 0 ? (
            <Empty text="No empty or failed calls in the last 30 days." />
          ) : (
            <div className="group/more">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Request</th>
                      <th className={th}>Tool</th>
                      <th className={th}>Outcome</th>
                      <th className={cn(th, "text-right")}>Calls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.problems.map((p, i) => (
                      <tr key={`${p.tool}-${p.text}-${p.kind}`} className={cn("border-t border-[#2f2f2f]", extraRow(i))}>
                        <td className={cn(td, "max-w-[16rem] truncate")} title={p.text}>{p.text}</td>
                        <td className={td}>{p.tool}</td>
                        <td className={cn(td, p.kind === "error" ? "text-red-400" : "text-amber-300")}>{p.kind}</td>
                        <td className={cn(td, "text-right tabular-nums")}>{n(p.count)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ShowAll shown={stats.problems.length} distinct={stats.problemsDistinct} />
            </div>
          )}
        </Section>
      </div>

      <Section title="Recent 50" meta="Newest first · UTC">
        {stats.recent.length === 0 ? (
          <Empty text="No calls recorded in the last 30 days." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Time (UTC)</th>
                  <th className={th}>Tool</th>
                  <th className={th}>Args</th>
                  <th className={cn(th, "text-right")}>Results</th>
                  <th className={th}>Status</th>
                  <th className={cn(th, "text-right")}>Latency</th>
                  <th className={th}>Country</th>
                  <th className={th}>Caller</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent.map((r) => (
                  <tr key={r.id} className="border-t border-[#2f2f2f]">
                    <td className={cn(td, "tabular-nums")}>{formatTime(r.at)}</td>
                    <td className={td}>{r.tool}</td>
                    <td className={cn(td, "max-w-[18rem] truncate font-mono")}>{r.args || "–"}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{r.resultCount === null ? "–" : n(r.resultCount)}</td>
                    <td className={cn(td, r.status === "error" ? "text-red-400" : r.status === "not_found" ? "text-amber-300" : "")}>
                      {r.status}
                    </td>
                    <td className={cn(td, "text-right tabular-nums")}>
                      {r.durationMs === null ? "–" : `${n(r.durationMs)} ms`}
                    </td>
                    <td className={td}>{r.country ?? "–"}</td>
                    <td className={cn(td, "font-mono")}>{r.caller ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <p className="text-xs leading-relaxed text-[#8a8a8a]">
        Requests refused with a 429 (daily quota or the firewall&apos;s per-minute limit) are not logged and not shown.
        Days are UTC. Your own calls are matched by your current network only: calls from another network, such as
        mobile data, are not excluded, and other people sharing your exit IP are excluded with you.
      </p>
    </div>
  )
}
