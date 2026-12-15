"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ChevronUp } from "lucide-react"
import { usePathname } from "next/navigation"
import { ShareRow } from "@/components/share-row"
import { ATLAS_SITE_TAGLINE } from "@/components/atlas-site-tagline"
import { AtlasLogoMark } from "@/components/atlas-logo-mark"
import { publicAbsoluteUrl } from "@/lib/site-url"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"

const DEFAULT_SHARE_TITLE = "AI Atlas — Daily updates on AI signals and real-world use cases"

/**
 * Footer link columns, in the shape aiusecasehub.com uses: a brand block
 * beside grouped columns, over a legal bar.
 *
 * Theirs runs to five columns and 33 links; AI Atlas has eight sections, so
 * three columns keeps them full instead of leaving two mostly empty.
 *
 * Rendered only in the inline layout. The fixed layout is the globe's floating
 * bar, and a block this tall would cover the map.
 */
const FOOTER_COLUMNS: Array<{
  title: string
  links: Array<{ label: string; href: string }>
}> = [
  {
    title: "Explore",
    links: [
      { label: "Globe", href: "/" },
      { label: "Use Cases", href: "/use-cases" },
      { label: "Industries", href: "/industries" },
      { label: "Countries", href: "/countries" },
      { label: "Data Quality Dashboard", href: "/quality" },
    ],
  },
  {
    title: "Updates",
    links: [
      { label: "Signals", href: "/news" },
      { label: "Blog", href: "/blog" },
      { label: "MCP Server", href: "/mcp" },
    ],
  },
]

export interface AtlasSiteFooterProps {
  /**
   * Omit on cached detail pages: the time changes daily, and printing it in
   * their HTML would make every one of them a changed, billed ISR write each
   * day. Without it the footer reads /api/latest-data-update in the browser.
   */
  latestDataUpdateCet?: string
  /** Globe: fixed bottom bar; index: flows below main content */
  layout?: "fixed" | "inline"
  /** Used for the X/email share text; LinkedIn reads the page's OG tags instead. */
  shareTitle?: string
}

const linkClass =
  "text-[15px] text-slate-400 transition-colors hover:text-[#43cc93] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#43cc93]/40"

function useLatestDataUpdate(fromServer: string | undefined): string {
  const [fetched, setFetched] = useState("—")
  useEffect(() => {
    if (fromServer !== undefined) return
    let cancelled = false
    fetch("/api/latest-data-update")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { value?: unknown } | null) => {
        if (!cancelled && typeof body?.value === "string") setFetched(body.value)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [fromServer])
  return fromServer ?? fetched
}

export function AtlasSiteFooter({
  latestDataUpdateCet: latestFromServer,
  layout = "fixed",
  shareTitle,
}: AtlasSiteFooterProps) {
  const latestDataUpdateCet = useLatestDataUpdate(latestFromServer)
  const pathname = usePathname()
  const shareUrl = publicAbsoluteUrl(pathname || "/")
  const fixedBarRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = fixedBarRef.current
    if (!bar) return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--globe-footer-height", `${Math.round(bar.getBoundingClientRect().height)}px`)
    })
    observer.observe(bar)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--globe-footer-height")
    }
  }, [])

  const aboutDialog = (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            layout === "inline"
              ? cn(linkClass, "text-left")
              : "px-1 py-0.5 text-xs text-slate-200 transition-colors hover:text-cyan-300 sm:px-2 sm:py-1 sm:text-[15px]",
          )}
        >
          About
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md border-slate-700 bg-slate-950/95 text-slate-100">
        <DialogHeader>
          <DialogTitle>About AI Atlas</DialogTitle>
          <DialogDescription className="text-slate-400">
            Data transparency and attribution.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-[15px] text-slate-200">
          <p>
            <span className="font-medium text-slate-100">Data sources:</span>{" "}
            Organization websites, public announcements, and curated AI use-case records.
          </p>
          <p>
            <span className="font-medium text-slate-100">Method note:</span>{" "}
            Locations, categories, and links are best-effort and may contain
            inaccuracies.
          </p>
          <p>
            <span className="font-medium text-slate-100">Maintainer:</span>{" "}
            Ran{" "}
            <a
              href="mailto:allenheran@gmail.com"
              className="text-cyan-300 underline underline-offset-2 hover:text-cyan-200"
            >
              allenheran@gmail.com
            </a>
            {" · "}
            <a
              href="https://www.linkedin.com/in/ran-he-1968885"
              target="_blank"
              rel="noreferrer"
              className="text-cyan-300 underline underline-offset-2 hover:text-cyan-200"
            >
              LinkedIn
            </a>
          </p>
          <div className="space-y-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 p-3 text-xs text-slate-400">
            <p className="font-medium uppercase tracking-wide text-slate-300">
              Disclaimer
            </p>
            <p>
              Information is provided for reference only and does not constitute
              professional advice.
            </p>
            <p>
              Data may be incomplete, delayed, or inaccurate; please verify with
              official sources.
            </p>
            <p>
              Organization names, logos, and trademarks belong to their respective owners.
            </p>
          </div>
          <p className="text-xs text-slate-400">
            Latest Data Update: {latestDataUpdateCet} · © 2026 AI Atlas. All rights
            reserved.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )

  if (layout === "inline") {
    return (
      <footer className="pointer-events-auto mt-0 border-t border-[#2f2f2f] pt-10 pb-10 text-slate-300">
        {/* One grid, one row. Provenance used to sit in a second banded block
            below, which read as a separate panel while the top row stood half
            empty; as a fourth column it fills that space and the band goes
            away. */}
        {/* Not six equal columns. The brand column carries the copyright line,
            which at 14px needs 397px and had 395px, so it wrapped and stranded
            the timezone on a line of its own. These proportions give it 419px
            and shift the two link columns right to pay for it. Equal sevenths
            would have been simpler but squeeze the link columns to 151px,
            which is where "Data Quality Dashboard" starts wrapping. */}
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-[minmax(0,1.6fr)_minmax(0,0.65fr)_minmax(0,0.5fr)_minmax(0,1.65fr)]">
          <div className="col-span-2 min-w-0 md:col-span-1">
            <Link href="/" className="flex items-center gap-2" aria-label="AI Atlas home">
              <AtlasLogoMark className="h-9 w-9" />
              <span className="text-lg font-semibold tracking-tight text-white">
                AI Atlas
              </span>
            </Link>
            {/* The site's own tagline, shared with the header, rather than a
                second description that could drift from it. */}
            <p className="mt-3 text-pretty text-[15px] leading-relaxed text-slate-400">
              {ATLAS_SITE_TAGLINE}
            </p>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-400">
              Maintained by Ran
              {" · "}
              <a href="mailto:allenheran@gmail.com" className={linkClass}>
                Contact
              </a>
              {" · "}
              <a
                href="https://www.linkedin.com/in/ran-he-1968885"
                target="_blank"
                rel="noreferrer"
                className={linkClass}
              >
                LinkedIn
              </a>
            </p>
            {/* Sits with the contact links rather than in the legal bar: these
                share the current page, and bottom-right icons with nothing
                around them read as social profiles instead. */}
            <ShareRow
              url={shareUrl}
              title={shareTitle ?? DEFAULT_SHARE_TITLE}
              className="mt-5 gap-1.5"
            />
            {/* Set like the Disclaimer paragraph rather than a step smaller.
                The extra space above still keeps it from reading as a fifth
                list item. */}
            <p className="mt-6 text-[15px] leading-relaxed text-slate-500">
              {/* Narrower than the column on md and up (see the grid above), so
                  it sets on one line there. Where it does have to wrap - below
                  md - the timestamp stays whole rather than stranding CET. */}
              © 2026 AI Atlas · Latest Data Update:{" "}
              <span className="whitespace-nowrap">{latestDataUpdateCet}</span>
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title} className="flex flex-col">
              <p className="text-[15px] font-semibold text-slate-100">{column.title}</p>
              <ul className="mt-3 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className={linkClass}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          {/* Was an About dialog. A modal hides provenance behind a click,
              which is the wrong default for a site whose case for itself is
              that every record is sourced. */}
          <div className="col-span-2 min-w-0 md:col-span-1">
            <p className="text-[15px] font-semibold text-slate-100">Methodology &amp; Agents</p>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-400">
              How the atlas is sourced and curated &mdash; by a team of agents,
              against written rules, with a human review before anything is
              published.{" "}
              <Link
                href="/methodology-and-agents"
                className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/40"
              >
                See how cases are selected
              </Link>
            </p>
            <p className="mt-5 text-[15px] font-semibold text-slate-100">Disclaimer</p>
            <p className="mt-2 text-[15px] leading-relaxed text-slate-400">
              Information is provided for reference only and does not constitute
              professional advice. Data may be incomplete, delayed, or inaccurate;
              please verify with official sources. Organization names, logos, and
              trademarks belong to their respective owners.
            </p>
          </div>
        </div>

      </footer>
    )
  }

  return (
    <div ref={fixedBarRef} className="pointer-events-auto fixed bottom-0 left-1/2 z-20 w-full -translate-x-1/2 px-2">
      <div className="mx-auto flex max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-x-3 gap-y-1 px-2 py-2 text-xs text-slate-300 sm:max-w-none sm:text-[15px]">
        <span className="whitespace-nowrap text-center">
          Latest Data Update: {latestDataUpdateCet}
        </span>
        {/* Wraps rather than running off the side: with four items this row is
            wider than a phone. The dividers are hidden once it wraps, where
            they strand a dangling pipe at the end of a line. */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="hidden text-slate-600 sm:inline">|</span>
          <Link
            href="/quality"
            className="whitespace-nowrap px-1 py-0.5 text-xs text-slate-200 transition-colors hover:text-cyan-300 sm:px-2 sm:py-1 sm:text-[15px]"
          >
            Data Quality Dashboard
          </Link>
          <span className="hidden text-slate-600 sm:inline">|</span>
          <Link
            href="/methodology-and-agents"
            className="whitespace-nowrap px-1 py-0.5 text-xs text-slate-200 transition-colors hover:text-cyan-300 sm:px-2 sm:py-1 sm:text-[15px]"
          >
            Methodology &amp; Agents
          </Link>
          <span className="hidden text-slate-600 sm:inline">|</span>
          <Link
            href="/mcp"
            className="whitespace-nowrap px-1 py-0.5 text-xs text-slate-200 transition-colors hover:text-cyan-300 sm:px-2 sm:py-1 sm:text-[15px]"
          >
            MCP Server
          </Link>
          <span className="hidden text-slate-600 sm:inline">|</span>
          {aboutDialog}
          <span className="hidden text-slate-600 sm:inline">|</span>
          <span className="whitespace-nowrap">© 2026 AI Atlas</span>
          <span className="hidden text-slate-600 sm:inline">|</span>
          <Sheet>
            <SheetTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 whitespace-nowrap px-1 py-0.5 text-xs text-slate-200 transition-colors hover:text-cyan-300 sm:px-2 sm:py-1 sm:text-[15px]"
              >
                More
                <ChevronUp className="size-3.5 sm:size-4" aria-hidden />
              </button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              aria-describedby={undefined}
              className="z-[21010] max-h-[85dvh] gap-0 overflow-y-auto dark rounded-t-2xl border-slate-700 bg-[#121212] px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-slate-100 sm:px-8"
            >
              <SheetTitle className="sr-only">AI Atlas</SheetTitle>
              <div className="mx-auto w-full max-w-7xl">
                <AtlasSiteFooter latestDataUpdateCet={latestDataUpdateCet} layout="inline" shareTitle={shareTitle} />
              </div>
            </SheetContent>
          </Sheet>
        </div>
        <ShareRow
          url={shareUrl}
          title={shareTitle ?? DEFAULT_SHARE_TITLE}
          label={null}
          className="justify-center gap-1.5"
        />
      </div>
    </div>
  )
}
