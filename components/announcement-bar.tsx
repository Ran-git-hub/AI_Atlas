"use client"

import { useEffect } from "react"
import { Megaphone } from "lucide-react"

/**
 * The text comes from the root layout, so it is in the page's HTML: no request
 * per page view and no bar popping in after load. Saving an announcement purges
 * its tag, which regenerates the pages on their next visit.
 */
export function AnnouncementBar({ content }: { content: string }) {
  // Tell the globe's fixed search bar how much to offset when visible.
  useEffect(() => {
    document.documentElement.style.setProperty("--announcement-height", content ? "25px" : "0px")
    return () => {
      document.documentElement.style.setProperty("--announcement-height", "0px")
    }
  }, [content])

  if (!content) return null

  return (
    <div className="relative z-[60] flex h-8 items-center overflow-hidden border-b border-orange-600/30 bg-orange-950/60">
      <div className="flex shrink-0 items-center gap-2 px-3">
        <Megaphone className="h-3.5 w-3.5 shrink-0 text-orange-400" />
      </div>
      <div className="flex-1 overflow-hidden">
        <p
          className="inline-block whitespace-nowrap text-sm text-orange-300"
          style={{ animation: "marquee 20s linear infinite" }}
        >
          {content}
        </p>
      </div>
    </div>
  )
}
