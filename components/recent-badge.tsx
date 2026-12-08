"use client"

import * as React from "react"
import { StatusBadge } from "@/components/status-badge"

/**
 * The "New" pill for a cached page. The page is rendered once and served for
 * days, so the 24h window is judged in the browser: nothing on the server and
 * on the first client render, which keeps hydration identical.
 */
export function RecentBadge({ timestamp }: { timestamp: string | null }) {
  const [nowMs, setNowMs] = React.useState<number | null>(null)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock may only be read after mount so server and first client render agree
  React.useEffect(() => setNowMs(Date.now()), [])
  if (nowMs === null) return null
  const ts = Date.parse(timestamp ?? "")
  if (!Number.isFinite(ts) || nowMs - ts > 24 * 60 * 60 * 1000) return null
  return <StatusBadge kind="new" />
}
